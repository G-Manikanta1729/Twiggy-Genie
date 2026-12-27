import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import {
  calculateDeliveryEta,
  computeOrderLifecycleDelays,
} from "../src/lib/geo";
import { MCP_TOOL_CATALOG, executeMcpTool } from "../src/mcp/tools";
import { prisma } from "../src/lib/prisma";
import {
  clearOrderLifecycleTimers,
  isOrderFastForwardEnabled,
} from "../src/services/order.service";

let server: Server;
let baseUrl = "";
const createdUserIds: string[] = [];

async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    participantToken?: string;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.participantToken) {
    headers["X-Participant-Token"] = options.participantToken;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function createEvalUser(
  overrides: Partial<{
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget: number;
  }> = {},
): Promise<{ token: string; userId: string }> {
  const res = await api("/api/eval/token", {
    method: "POST",
    body: {
      diet: overrides.diet ?? "veg",
      allergens: overrides.allergens ?? [],
      city: overrides.city ?? "Bengaluru",
      budget: overrides.budget ?? 3000,
    },
  });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  const userId = (me.data.user as { id: string }).id;
  createdUserIds.push(userId);
  return { token, userId };
}

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  await prisma.$disconnect();
});

describe("Dynamic ETA, ETA-Aligned Lifecycle, Test-Only Fast Forward & Group Poll Sync", () => {
  it("1 & 2. calculates dynamic ETA from dish prep time + address coordinates and falls back cleanly when GPS is missing", () => {
    const restLat = 13.04221;
    const restLng = 77.61355;

    // Near address (~1.2 km away) vs Far address (~10 km away)
    const nearEta = calculateDeliveryEta({
      prepMinutes: 12,
      restaurantLat: restLat,
      restaurantLng: restLng,
      userLat: 13.052,
      userLng: 77.618,
    });
    const farEta = calculateDeliveryEta({
      prepMinutes: 12,
      restaurantLat: restLat,
      restaurantLng: restLng,
      userLat: 12.95,
      userLng: 77.62,
    });
    assert.equal(nearEta.etaSource, "haversine_gps");
    assert.equal(farEta.etaSource, "haversine_gps");
    assert.ok(nearEta.distanceKm !== null && farEta.distanceKm !== null);
    assert.ok(farEta.distanceKm! > nearEta.distanceKm!);
    assert.ok(farEta.travelMinutes > nearEta.travelMinutes);
    assert.ok(farEta.etaMinutes > nearEta.etaMinutes);

    // Different prep times yield proportionally different ETAs
    const quickPrep = calculateDeliveryEta({
      prepMinutes: 10,
      restaurantLat: restLat,
      restaurantLng: restLng,
      userLat: 12.95,
      userLng: 77.62,
    });
    const slowPrep = calculateDeliveryEta({
      prepMinutes: 28,
      restaurantLat: restLat,
      restaurantLng: restLng,
      userLat: 12.95,
      userLng: 77.62,
    });
    assert.equal(slowPrep.etaMinutes - quickPrep.etaMinutes, 18);

    // Missing delivery GPS falls back honestly without fabricating distance
    const noGps = calculateDeliveryEta({
      prepMinutes: 20,
      restaurantLat: restLat,
      restaurantLng: restLng,
      userLat: null,
      userLng: null,
    });
    assert.equal(noGps.etaSource, "city_fallback_no_gps");
    assert.equal(noGps.distanceKm, null);
    assert.equal(noGps.etaMinutes, 20 + noGps.travelMinutes);

    // Missing/invalid restaurant coords also fall back honestly
    const badRest = calculateDeliveryEta({
      prepMinutes: 15,
      restaurantLat: Number.NaN,
      restaurantLng: restLng,
      userLat: 12.95,
      userLng: 77.62,
    });
    assert.equal(badRest.etaSource, "city_fallback_no_gps");
    assert.equal(badRest.distanceKm, null);
  });

  it("3. maintains ETA consistency across Cart, Preview (including non-default address), Placed Order, My Orders, Tracking & Group Orders", async () => {
    const rest = await prisma.restaurant.findUniqueOrThrow({ where: { id: "R001" } });
    const fastDish = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: "R001", vegType: "veg", prepMinutes: { lte: 15 } },
      orderBy: { prepMinutes: "asc" },
    });
    const slowDish = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: "R001", vegType: "veg", prepMinutes: { gte: 20 } },
      orderBy: { prepMinutes: "desc" },
    });

    const user = await createEvalUser({ diet: "veg", city: "Bengaluru", budget: 3000 });

    // Create default address WITHOUT coords -> city_fallback_no_gps
    const addrNoGpsRes = await api("/api/profile/addresses", {
      method: "POST",
      token: user.token,
      body: {
        label: "Fallback Addr",
        line1: "MG Road",
        city: "Bengaluru",
        isDefault: true,
      },
    });
    assert.equal(addrNoGpsRes.status, 201);

    // Create second saved address WITH coords far from R001 -> haversine_gps
    const addrFarRes = await api("/api/profile/addresses", {
      method: "POST",
      token: user.token,
      body: {
        label: "Far Home",
        line1: "Electronic City",
        city: "Bengaluru",
        lat: 12.845,
        lng: 77.66,
        isDefault: false,
      },
    });
    assert.equal(addrFarRes.status, 201);
    const farAddrId = (addrFarRes.data.address as { id: string }).id;

    // Add fast dish and check Cart vs Preview vs Placed consistency
    await api("/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dishId: fastDish.id, quantity: 1 },
    });
    const cartFast = await api("/api/cart", { token: user.token });
    const cartFastEta = (cartFast.data.cart as { eta: { etaMinutes: number; etaSource: string; distanceKm: number | null } }).eta;
    assert.equal(cartFastEta.etaSource, "city_fallback_no_gps");
    assert.equal(cartFastEta.distanceKm, null);

    // Adding slow dish increases ETA accurately
    await api("/api/cart/items", {
      method: "POST",
      token: user.token,
      body: { dishId: slowDish.id, quantity: 1 },
    });
    const cartBoth = await api("/api/cart", { token: user.token });
    const cartBothEta = (cartBoth.data.cart as { eta: { etaMinutes: number; prepMinutes: number } }).eta;
    assert.equal(cartBothEta.prepMinutes, slowDish.prepMinutes);
    assert.ok(cartBothEta.etaMinutes > cartFastEta.etaMinutes);

    // Preview with default address matches Cart exactly
    const prevDefault = await api("/api/orders/preview", { method: "POST", token: user.token });
    const prevDefaultEta = (prevDefault.data.preview as { eta: { etaMinutes: number; etaSource: string } }).eta;
    assert.equal(prevDefaultEta.etaMinutes, cartBothEta.etaMinutes);
    assert.equal(prevDefaultEta.etaSource, "city_fallback_no_gps");

    // Preview with far GPS address switches to haversine_gps and differs honestly
    const prevFar = await api("/api/orders/preview", {
      method: "POST",
      token: user.token,
      body: { addressId: farAddrId },
    });
    const prevFarData = prevFar.data.preview as {
      confirmationId: string;
      eta: { etaMinutes: number; etaSource: string; distanceKm: number | null };
    };
    assert.equal(prevFarData.eta.etaSource, "haversine_gps");
    assert.ok(prevFarData.eta.distanceKm !== null && prevFarData.eta.distanceKm > 15);
    assert.notEqual(prevFarData.eta.etaMinutes, prevDefaultEta.etaMinutes);

    // Place order with far GPS address -> matches preview, list, and tracking exactly
    const placed = await api("/api/orders", {
      method: "POST",
      token: user.token,
      body: { confirmationId: prevFarData.confirmationId, addressId: farAddrId },
    });
    assert.equal(placed.status, 201);
    const placedOrder = placed.data.order as { id: string; etaMinutes: number };
    assert.equal(placedOrder.etaMinutes, prevFarData.eta.etaMinutes);
    clearOrderLifecycleTimers(placedOrder.id);

    const listRes = await api("/api/orders", { token: user.token });
    const found = (listRes.data.orders as Array<{ id: string; etaMinutes: number }>).find(
      (o) => o.id === placedOrder.id,
    );
    assert.equal(found?.etaMinutes, prevFarData.eta.etaMinutes);

    const trackRes = await api(`/api/orders/${placedOrder.id}`, { token: user.token });
    assert.equal((trackRes.data.order as { etaMinutes: number }).etaMinutes, prevFarData.eta.etaMinutes);

    // Group order summary uses organizer's default address coords identically
    const grp = await api("/api/group-orders", {
      method: "POST",
      token: user.token,
      body: { restaurantId: rest.id },
    });
    const shareCode = (grp.data.group as { shareCode: string }).shareCode;
    await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: user.token,
      body: { dishId: slowDish.id, quantity: 1 },
    });
    const grpSummary = await api(`/api/group-orders/${shareCode}`, { token: user.token });
    assert.equal(
      (grpSummary.data.group as { eta: { etaMinutes: number; etaSource: string } }).eta.etaMinutes,
      cartBothEta.etaMinutes,
    );
  });

  it("4. derives ETA-aligned lifecycle transition timings strictly from prepMinutes and travelMinutes", () => {
    const shortOrder = computeOrderLifecycleDelays({
      prepMinutes: 10,
      travelMinutes: 8,
    });
    const longOrder = computeOrderLifecycleDelays({
      prepMinutes: 25,
      travelMinutes: 20,
    });

    assert.equal(shortOrder.acceptMs, 60_000);
    assert.equal(shortOrder.preparingMs, 120_000);
    assert.equal(shortOrder.outForDeliveryMs, 10 * 60_000);
    assert.equal(shortOrder.deliveredMs, (10 + 8) * 60_000);

    assert.equal(longOrder.outForDeliveryMs, 25 * 60_000);
    assert.equal(longOrder.deliveredMs, (25 + 20) * 60_000);
    assert.ok(longOrder.deliveredMs > shortOrder.deliveredMs);
    assert.ok(longOrder.acceptMs < longOrder.preparingMs);
    assert.ok(longOrder.preparingMs < longOrder.outForDeliveryMs);
    assert.ok(longOrder.outForDeliveryMs < longOrder.deliveredMs);
  });

  it("5-10. enforces test-mode authz on Fast Forward, preserves exact 8 MCP tools, single-step transitions, and cancellation rules", async () => {
    // Preserve exact 8 public MCP tools
    assert.equal(MCP_TOOL_CATALOG.length, 8);
    assert.equal(
      MCP_TOOL_CATALOG.some((t) => t.name.includes("advance") || t.name.includes("forward")),
      false,
    );

    const dish = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: "R001", vegType: "veg" },
    });
    const user = await createEvalUser({ diet: "veg", city: "Bengaluru", budget: 2000 });
    const other = await createEvalUser({ diet: "veg", city: "Bengaluru", budget: 2000 });
    const authUser = await prisma.user.findUniqueOrThrow({ where: { id: user.userId } });

    async function createOrder() {
      await api("/api/cart/items", {
        method: "POST",
        token: user.token,
        body: { dishId: dish.id, quantity: 1 },
      });
      const prev = await api("/api/orders/preview", { method: "POST", token: user.token });
      const cid = (prev.data.preview as { confirmationId: string }).confirmationId;
      const placed = await api("/api/orders", {
        method: "POST",
        token: user.token,
        body: { confirmationId: cid },
      });
      return (placed.data.order as { id: string }).id;
    }

    const orderId = await createOrder();

    // Production-mode flag enforcement: disabled by default & when false; enabled ONLY when ENABLE_ORDER_FAST_FORWARD=true
    const prevFlag = process.env.ENABLE_ORDER_FAST_FORWARD;
    const prevEnv = process.env.NODE_ENV;
    const prevTestCtx = process.env.NODE_TEST_CONTEXT;
    try {
      // 1. Production with flag removed/unset -> disabled (403)
      delete process.env.ENABLE_ORDER_FAST_FORWARD;
      delete process.env.NODE_TEST_CONTEXT;
      process.env.NODE_ENV = "production";
      assert.equal(isOrderFastForwardEnabled(), false);
      const listProdUnset = await api("/api/orders", { token: user.token });
      assert.equal(listProdUnset.data.fastForwardEnabled, false);
      const blockedProdUnset = await api(`/api/orders/${orderId}/advance`, {
        method: "POST",
        token: user.token,
      });
      assert.equal(blockedProdUnset.status, 403);
      assert.equal(
        (blockedProdUnset.data.error as { code: string }).code,
        "FAST_FORWARD_DISABLED",
      );

      // 2. Production with ENABLE_ORDER_FAST_FORWARD=false -> disabled (403)
      process.env.ENABLE_ORDER_FAST_FORWARD = "false";
      assert.equal(isOrderFastForwardEnabled(), false);
      const listDisabled = await api("/api/orders", { token: user.token });
      assert.equal(listDisabled.data.fastForwardEnabled, false);
      const blocked = await api(`/api/orders/${orderId}/advance`, {
        method: "POST",
        token: user.token,
      });
      assert.equal(blocked.status, 403);
      assert.equal(
        (blocked.data.error as { code: string }).code,
        "FAST_FORWARD_DISABLED",
      );

      // 3. Production with ENABLE_ORDER_FAST_FORWARD=true -> explicitly enabled (200)
      process.env.ENABLE_ORDER_FAST_FORWARD = "true";
      assert.equal(isOrderFastForwardEnabled(), true);
      const listProdEnabled = await api("/api/orders", { token: user.token });
      assert.equal(listProdEnabled.data.fastForwardEnabled, true);
    } finally {
      if (prevFlag === undefined) delete process.env.ENABLE_ORDER_FAST_FORWARD;
      else process.env.ENABLE_ORDER_FAST_FORWARD = prevFlag;
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevTestCtx === undefined) delete process.env.NODE_TEST_CONTEXT;
      else process.env.NODE_TEST_CONTEXT = prevTestCtx;
    }

    // Re-enabled in test mode; another user cannot advance someone else's order
    const otherAdv = await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token: other.token,
    });
    assert.equal(otherAdv.status, 404);

    // Single-stage sequential progression + cancellation rules
    const steps: Array<"ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED"> = [
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ];
    for (const s of steps) {
      const adv = await api(`/api/orders/${orderId}/advance`, {
        method: "POST",
        token: user.token,
      });
      assert.equal(adv.status, 200);
      assert.equal((adv.data.order as { status: string }).status, s);
      if (s !== "ACCEPTED") {
        const c = await executeMcpTool(authUser, "cancel_order", { orderId });
        assert.equal(c.ok, false);
        assert.equal(c.error, "INVALID_ORDER_STATE");
      }
    }

    // Terminal DELIVERED cannot advance further
    const pastDelivered = await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token: user.token,
    });
    assert.equal(pastDelivered.status, 409);

    // Cancelled orders in PLACED & ACCEPTED cannot be advanced or overwritten
    const oPlaced = await createOrder();
    assert.equal(
      (await executeMcpTool(authUser, "cancel_order", { orderId: oPlaced })).ok,
      true,
    );
    assert.equal(
      (await api(`/api/orders/${oPlaced}/advance`, { method: "POST", token: user.token })).status,
      409,
    );

    const oAccepted = await createOrder();
    await api(`/api/orders/${oAccepted}/advance`, { method: "POST", token: user.token });
    assert.equal(
      (await executeMcpTool(authUser, "cancel_order", { orderId: oAccepted })).ok,
      true,
    );
    const lateAdv = await api(`/api/orders/${oAccepted}/advance`, {
      method: "POST",
      token: user.token,
    });
    assert.equal(lateAdv.status, 409);
  });

  it("11. Group Poll Sync endpoint always returns authoritative latest participant preferences & selections", async () => {
    const org = await createEvalUser({ diet: "veg", city: "Bengaluru", budget: 2000 });
    const friend = await createEvalUser({ diet: "veg", city: "Bengaluru", budget: 2000 });

    const created = await api("/api/group-orders", {
      method: "POST",
      token: org.token,
      body: { restaurantId: "R001" },
    });
    const shareCode = (created.data.group as { shareCode: string }).shareCode;
    const joined = await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      token: friend.token,
      body: { displayName: "Sync Friend" },
    });
    const friendParticipantId = (joined.data.participant as { participantId: string }).participantId;
    const friendToken = (joined.data.participant as { participantToken: string }).participantToken;

    await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: org.token,
      body: { title: "Sync Poll" },
    });

    // Friend submits completed preferences + selects a dish
    await api(`/api/group-orders/${shareCode}/poll/preferences`, {
      method: "PUT",
      token: friend.token,
      participantToken: friendToken,
      body: {
        preferredCuisines: ["South Indian"],
        preferredDiet: "veg",
        preferredBudget: 400,
        preferredSpice: 3,
        preferencesStep: 5,
        complete: true,
      },
    });
    const dishesRes = await api(`/api/group-orders/${shareCode}/poll/dishes?restaurantId=R001`, {
      token: friend.token,
      participantToken: friendToken,
    });
    const dishId = (dishesRes.data.items as Array<{ id: string }>)[0]!.id;
    await api(`/api/group-orders/${shareCode}/poll/selections`, {
      method: "PUT",
      token: friend.token,
      participantToken: friendToken,
      body: { dishId, quantity: 2 },
    });

    // Organizer syncs authoritative poll state and sees Friend's exact updates
    const orgSync = await api(`/api/group-orders/${shareCode}/poll/guided`, {
      token: org.token,
    });
    assert.equal(orgSync.status, 200);
    const members = orgSync.data.members as Array<{
      participantId: string;
      displayName: string;
      preferencesStatus: string;
      selectionCount: number;
    }>;
    const friendMember = members.find((m) => m.participantId === friendParticipantId);
    assert.equal(friendMember?.preferencesStatus, "Completed");
    assert.equal(friendMember?.selectionCount, 2);
    assert.equal((orgSync.data.otherSelections as unknown[]).length, 1);
  });
});
