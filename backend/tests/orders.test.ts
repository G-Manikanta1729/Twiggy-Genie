import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { executeMcpTool } from "../src/mcp/tools";
import { prisma } from "../src/lib/prisma";

let server: Server;
let baseUrl: string;
const evalUserIds: string[] = [];

async function api(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

async function createEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await api("/api/eval/token", { method: "POST", body: profile });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  evalUserIds.push((me.data.user as Record<string, unknown>).id as string);
  return token;
}

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (evalUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: evalUserIds } } });
  }
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  await prisma.$disconnect();
});

describe("Feature 3 — Cart, Order Confirmation & Lifecycle", () => {
  it("blocks closed restaurants, diet violations, and allergen conflicts on add_to_cart", async () => {
    const closedDish = await prisma.dish.findFirst({
      where: { restaurantId: "R013", vegType: "veg" },
    });
    const nonVegDish = await prisma.dish.findFirst({
      where: { restaurant: { isOpen: true }, vegType: "nonveg" },
    });
    const peanutDish = await prisma.dish.findFirst({
      where: {
        restaurant: { isOpen: true },
        vegType: "veg",
        allergens: { has: "peanut" },
      },
    });

    assert.ok(closedDish && nonVegDish && peanutDish);

    const token = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1500,
    });

    const resClosed = await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: closedDish.id, quantity: 1 },
    });
    assert.equal(resClosed.status, 400);

    const resNonVeg = await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: nonVegDish.id, quantity: 1 },
    });
    assert.equal(resNonVeg.status, 400);

    const resPeanut = await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: peanutDish.id, quantity: 1 },
    });
    assert.equal(resPeanut.status, 400);
  });

  it("enforces budget, cart-modification invalidation, expiry, and single-use confirmation", async () => {
    const safeDish = await prisma.dish.findFirst({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 400 },
      },
    });
    assert.ok(safeDish);

    // User with tight budget
    const token = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 100,
    });

    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });

    const overBudget = await api("/api/orders/preview", {
      method: "POST",
      token,
    });
    assert.equal(overBudget.status, 400);

    // Raise budget to 1000
    await api("/api/profile", {
      method: "PATCH",
      token,
      body: { budget: 1000 },
    });

    const preview1 = await api("/api/orders/preview", {
      method: "POST",
      token,
    });
    assert.equal(preview1.status, 200);
    const confirmationId1 = (preview1.data.preview as Record<string, unknown>)
      .confirmationId as string;

    // Modify cart after preview -> confirmationId1 must be rejected!
    await api(`/api/cart/items/${safeDish.id}`, {
      method: "PATCH",
      token,
      body: { quantity: 2 },
    });

    const staleAttempt = await api("/api/orders", {
      method: "POST",
      token,
      body: { confirmationId: confirmationId1 },
    });
    assert.equal(staleAttempt.status, 409);

    // Preview again for qty=2
    const preview2 = await api("/api/orders/preview", {
      method: "POST",
      token,
    });
    assert.equal(preview2.status, 200);
    const confirmationId2 = (preview2.data.preview as Record<string, unknown>)
      .confirmationId as string;

    // Another user cannot hijack confirmationId2
    const otherToken = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    const hijack = await api("/api/orders", {
      method: "POST",
      token: otherToken,
      body: { confirmationId: confirmationId2 },
    });
    assert.equal(hijack.status, 404);

    // Place order with valid confirmationId2
    const placed = await api("/api/orders", {
      method: "POST",
      token,
      body: { confirmationId: confirmationId2 },
    });
    assert.equal(placed.status, 201);
    const order = placed.data.order as Record<string, unknown>;
    assert.equal(order.status, "PLACED");

    // Reusing confirmationId2 fails
    const reuse = await api("/api/orders", {
      method: "POST",
      token,
      body: { confirmationId: confirmationId2 },
    });
    assert.equal(reuse.status, 409);

    // Test expired confirmation
    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: safeDish.id, quantity: 1 },
    });
    const preview3 = await api("/api/orders/preview", {
      method: "POST",
      token,
    });
    const confirmationId3 = (preview3.data.preview as Record<string, unknown>)
      .confirmationId as string;
    await prisma.orderConfirmation.update({
      where: { id: confirmationId3 },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredAttempt = await api("/api/orders", {
      method: "POST",
      token,
      body: { confirmationId: confirmationId3 },
    });
    assert.equal(expiredAttempt.status, 400);
  });

  it("requires explicit high-value confirmation above ₹2,000 and enforces lifecycle & cancellation", async () => {
    const expensiveDish = await prisma.dish.findFirst({
      where: {
        restaurant: { isOpen: true },
        vegType: "veg",
        price: { gte: 250 },
      },
    });
    assert.ok(expensiveDish);

    const token = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 5000,
    });

    const qty = Math.ceil(2100 / expensiveDish.price);
    await api("/api/cart/items", {
      method: "POST",
      token,
      body: { dishId: expensiveDish.id, quantity: qty },
    });

    const preview = await api("/api/orders/preview", { method: "POST", token });
    assert.equal(preview.status, 200);
    const p = preview.data.preview as Record<string, unknown>;
    assert.equal(p.requiresHighValueApproval, true);
    const confirmationId = p.confirmationId as string;

    // Missing confirmHighValue -> rejected
    const missingHv = await api("/api/orders", {
      method: "POST",
      token,
      body: { confirmationId, confirmHighValue: false },
    });
    assert.equal(missingHv.status, 400);

    // Explicit confirmHighValue: true -> placed
    const placed = await api("/api/orders", {
      method: "POST",
      token,
      body: { confirmationId, confirmHighValue: true },
    });
    assert.equal(placed.status, 201);
    const orderId = (placed.data.order as Record<string, unknown>).id as string;

    // Advance lifecycle: PLACED -> ACCEPTED -> PREPARING
    const adv1 = await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token,
    });
    assert.equal((adv1.data.order as Record<string, unknown>).status, "ACCEPTED");

    const adv2 = await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token,
    });
    assert.equal((adv2.data.order as Record<string, unknown>).status, "PREPARING");

    // Cannot cancel once PREPARING
    const cancelFail = await api(`/api/orders/${orderId}/cancel`, {
      method: "POST",
      token,
    });
    assert.equal(cancelFail.status, 409);

    // Advance to DELIVERED
    const adv3 = await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token,
    });
    assert.equal(
      (adv3.data.order as Record<string, unknown>).status,
      "OUT_FOR_DELIVERY",
    );
    const adv4 = await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token,
    });
    assert.equal((adv4.data.order as Record<string, unknown>).status, "DELIVERED");
  });

  it("enforces cancel_order (MCP & REST) rules across all lifecycle states and records cancellation metadata atomically", async () => {
    const safeDish = await prisma.dish.findFirst({
      where: {
        restaurantId: "R001",
        vegType: "veg",
        price: { lte: 400 },
      },
    });
    assert.ok(safeDish);

    const token = await createEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 2000,
    });
    const meRes = await api("/api/auth/me", { token });
    const userId = (meRes.data.user as { id: string }).id;
    const authUser = await prisma.user.findUniqueOrThrow({ where: { id: userId } });

    async function placeFreshOrder(): Promise<string> {
      const addRes = await api("/api/cart/items", {
        method: "POST",
        token,
        body: { dishId: safeDish!.id, quantity: 1 },
      });
      assert.equal(addRes.status, 200);
      const prevRes = await api("/api/orders/preview", { method: "POST", token });
      assert.equal(prevRes.status, 200);
      const confirmationId = (prevRes.data.preview as { confirmationId: string })
        .confirmationId;
      const placeRes = await api("/api/orders", {
        method: "POST",
        token,
        body: { confirmationId },
      });
      assert.equal(placeRes.status, 201);
      return (placeRes.data.order as { id: string }).id;
    }

    // 1. Successful cancellation in PLACED via MCP cancel_order
    const placedOrderId = await placeFreshOrder();
    const cancelPlaced = await executeMcpTool(authUser, "cancel_order", {
      orderId: placedOrderId,
      reason: "Changed my mind",
    });
    assert.equal(cancelPlaced.ok, true);
    const cancelledPlaced = (
      cancelPlaced.data as {
        order: { status: string; cancelledAt: string | Date | null; cancellationReason: string | null };
      }
    ).order;
    assert.equal(cancelledPlaced.status, "CANCELLED");
    assert.ok(cancelledPlaced.cancelledAt);
    assert.equal(cancelledPlaced.cancellationReason, "Changed my mind");

    // Duplicate cancel on already CANCELLED order rejected with INVALID_ORDER_STATE
    const repeatCancel = await executeMcpTool(authUser, "cancel_order", {
      orderId: placedOrderId,
    });
    assert.equal(repeatCancel.ok, false);
    assert.equal(repeatCancel.error, "INVALID_ORDER_STATE");

    // Cannot advance a CANCELLED order (simulates late transition safety)
    const advanceCancelled = await api(`/api/orders/${placedOrderId}/advance`, {
      method: "POST",
      token,
    });
    assert.equal(advanceCancelled.status, 409);
    assert.equal(
      (advanceCancelled.data.error as { code: string }).code,
      "INVALID_ORDER_STATE",
    );

    // 2. Successful cancellation in ACCEPTED via MCP cancel_order (with default reason for blank string)
    const acceptedOrderId = await placeFreshOrder();
    const toAccepted = await api(`/api/orders/${acceptedOrderId}/advance`, {
      method: "POST",
      token,
    });
    assert.equal((toAccepted.data.order as { status: string }).status, "ACCEPTED");

    const cancelAccepted = await executeMcpTool(authUser, "cancel_order", {
      orderId: acceptedOrderId,
      reason: "   ",
    });
    assert.equal(cancelAccepted.ok, true);
    const cancelledAccepted = (
      cancelAccepted.data as {
        order: { status: string; cancelledAt: string | Date | null; cancellationReason: string | null };
      }
    ).order;
    assert.equal(cancelledAccepted.status, "CANCELLED");
    assert.ok(cancelledAccepted.cancelledAt);
    assert.equal(cancelledAccepted.cancellationReason, "Cancelled by customer");

    // Verify DB persists CANCELLED and cleared timers do not overwrite it
    const acceptedAfter = await prisma.order.findUniqueOrThrow({
      where: { id: acceptedOrderId },
    });
    assert.equal(acceptedAfter.status, "CANCELLED");
    assert.ok(acceptedAfter.cancelledAt);

    // 3. Rejection in PREPARING, OUT_FOR_DELIVERY, and DELIVERED
    const nonCancelOrderId = await placeFreshOrder();
    for (const expectedStatus of [
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ] as const) {
      const adv = await api(`/api/orders/${nonCancelOrderId}/advance`, {
        method: "POST",
        token,
      });
      assert.equal(adv.status, 200);
      assert.equal((adv.data.order as { status: string }).status, expectedStatus);

      if (expectedStatus !== "ACCEPTED") {
        // MCP tool rejects with INVALID_ORDER_STATE
        const mcpCancel = await executeMcpTool(authUser, "cancel_order", {
          orderId: nonCancelOrderId,
          reason: "Too late",
        });
        assert.equal(mcpCancel.ok, false);
        assert.equal(mcpCancel.error, "INVALID_ORDER_STATE");

        // REST endpoint also rejects with 409 INVALID_ORDER_STATE
        const restCancel = await api(`/api/orders/${nonCancelOrderId}/cancel`, {
          method: "POST",
          token,
          body: { reason: "Too late" },
        });
        assert.equal(restCancel.status, 409);
        assert.equal(
          (restCancel.data.error as { code: string }).code,
          "INVALID_ORDER_STATE",
        );

        const unchanged = await prisma.order.findUniqueOrThrow({
          where: { id: nonCancelOrderId },
        });
        assert.equal(unchanged.status, expectedStatus);
        assert.equal(unchanged.cancelledAt, null);
        assert.equal(unchanged.cancellationReason, null);
      }
    }

    // 4. Race condition: concurrent cancel vs cancel permits exactly one winner
    const raceOrderId = await placeFreshOrder();
    const [race1, race2] = await Promise.all([
      executeMcpTool(authUser, "cancel_order", {
        orderId: raceOrderId,
        reason: "Cancel A",
      }),
      executeMcpTool(authUser, "cancel_order", {
        orderId: raceOrderId,
        reason: "Cancel B",
      }),
    ]);
    const wins = [race1, race2].filter((r) => r.ok).length;
    const losses = [race1, race2].filter(
      (r) => !r.ok && r.error === "INVALID_ORDER_STATE",
    ).length;
    assert.equal(wins, 1);
    assert.equal(losses, 1);
  });
});
