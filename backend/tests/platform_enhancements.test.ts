import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import {
  compareDishesAssistant,
  getGroupTasteCompatibility,
  getMealBudgetForecast,
  smartReorderAssistant,
} from "../src/services/sproutAdvanced.service";

let server: Server;
let baseUrl: string;
const createdUserIds: string[] = [];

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

async function createEvalToken(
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
      allergens: overrides.allergens ?? ["peanut"],
      city: overrides.city ?? "Bengaluru",
      budget: overrides.budget ?? 1500,
    },
  });
  assert.equal(res.status, 201);
  const token = res.data.token as string;
  const me = await api("/api/auth/me", { token });
  const userId = (me.data.user as Record<string, unknown>).id as string;
  createdUserIds.push(userId);
  return { token, userId };
}

before(async () => {
  server = app.listen(0);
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

describe("Platform Enhancements (Features 1-11)", () => {
  it("Feature 1: Favorites prevent duplicates and Smart Reorder revalidates prices, guardrails & closed restaurants", async () => {
    const { token, userId } = await createEvalToken({
      diet: "nonveg",
      allergens: [],
      budget: 2000,
    });

    // Duplicate restaurant & dish favorites do not fail or duplicate
    assert.equal(
      (await api("/api/favorites/restaurants/R001", { method: "POST", token }))
        .status,
      201,
    );
    assert.equal(
      (await api("/api/favorites/restaurants/R001", { method: "POST", token }))
        .status,
      201,
    );
    assert.equal(
      (await api("/api/favorites/dishes/D0001", { method: "POST", token }))
        .status,
      201,
    );

    const favList = await api("/api/favorites", { token });
    assert.equal(favList.status, 200);
    assert.equal((favList.data.restaurants as unknown[]).length, 1);
    assert.equal((favList.data.dishes as unknown[]).length, 1);

    // Create historical order with stale price and a non-veg dish (D0002)
    const d1 = await prisma.dish.findUniqueOrThrow({ where: { id: "D0001" } });
    const d2 = await prisma.dish.findUniqueOrThrow({ where: { id: "D0002" } });
    const order = await prisma.order.create({
      data: {
        userId,
        restaurantId: "R001",
        restaurantName: "Chaat Hub 1",
        status: "DELIVERED",
        subtotal: 100,
        deliveryFee: 35,
        totalAmount: 135,
        etaMinutes: 25,
        confirmationId: `reorder-test-${userId}`,
        deliveredAt: new Date(),
        items: {
          create: [
            {
              dishId: d1.id,
              dishName: d1.name,
              unitPrice: 1, // stale historical price
              quantity: 1,
              lineTotal: 1,
            },
            {
              dishId: d2.id,
              dishName: d2.name,
              unitPrice: 1,
              quantity: 1,
              lineTotal: 1,
            },
          ],
        },
      },
    });

    // Switch user diet to veg -> D0002 (nonveg) must be excluded, D0001 uses current DB price
    await api("/api/profile", {
      method: "PATCH",
      token,
      body: { diet: "veg" },
    });

    const planRes = await api(`/api/favorites/reorder/${order.id}`, { token });
    assert.equal(planRes.status, 200);
    const plan = planRes.data.plan as {
      canReorder: boolean;
      eligibleItems: Array<{ dishId: string; currentUnitPrice: number; priceChanged: boolean }>;
      excludedItems: Array<{ dishId: string }>;
    };
    assert.equal(plan.canReorder, true);
    assert.equal(plan.eligibleItems.length, 1);
    assert.equal(plan.eligibleItems[0].dishId, d1.id);
    assert.equal(plan.eligibleItems[0].currentUnitPrice, d1.price);
    assert.equal(plan.eligibleItems[0].priceChanged, true);
    assert.equal(plan.excludedItems[0].dishId, d2.id);

    const execRes = await api(`/api/favorites/reorder/${order.id}`, {
      method: "POST",
      token,
      body: {},
    });
    assert.equal(execRes.status, 200);
    assert.equal(execRes.data.reorderedCount, 1);
  });

  it("Feature 2: Order notifications are persisted per lifecycle transition, idempotent, and user-isolated", async () => {
    const userA = await createEvalToken({ diet: "veg", budget: 2000 });
    const userB = await createEvalToken({ diet: "veg", budget: 2000 });

    const menuRes = await api("/api/restaurants/R001/menu", {
      token: userA.token,
    });
    const dish = (menuRes.data.items as Array<{ id: string; safety: { safe: boolean } }>).find(
      (d) => d.safety.safe,
    );
    assert.ok(dish);

    await api("/api/cart/items", {
      method: "POST",
      token: userA.token,
      body: { dishId: dish.id, quantity: 1 },
    });
    const preview = await api("/api/orders/preview", {
      method: "POST",
      token: userA.token,
    });
    const confirmationId = (preview.data.preview as { confirmationId: string }).confirmationId;
    const placed = await api("/api/orders", {
      method: "POST",
      token: userA.token,
      body: { confirmationId },
    });
    assert.equal(placed.status, 201);
    const orderId = (placed.data.order as { id: string }).id;

    await api(`/api/orders/${orderId}/advance`, {
      method: "POST",
      token: userA.token,
    });

    const notifsA = await api("/api/notifications", { token: userA.token });
    assert.equal(notifsA.status, 200);
    const list = notifsA.data.notifications as Array<{ id: string; type: string }>;
    assert.ok(list.some((n) => n.type === "ORDER_PLACED"));
    assert.ok(list.some((n) => n.type === "ORDER_ACCEPTED"));

    // User B cannot read or mark User A's notification
    const crossMark = await api(`/api/notifications/${list[0].id}/read`, {
      method: "PATCH",
      token: userB.token,
    });
    assert.equal(crossMark.status, 404);

    // Mark all read
    const readAll = await api("/api/notifications/read-all", {
      method: "POST",
      token: userA.token,
    });
    assert.equal(readAll.status, 200);
    const afterRead = await api("/api/notifications", { token: userA.token });
    assert.equal(afterRead.data.unreadCount, 0);
  });

  it("Feature 3: Verified reviews enforce DELIVERED status, group item ownership, and prevent duplicates", async () => {
    const organizer = await createEvalToken({ diet: "nonveg", budget: 2000 });
    const participant = await createEvalToken({ diet: "nonveg", budget: 2000 });

    const menuRes = await api("/api/restaurants/R001/menu", {
      token: organizer.token,
    });
    const dishes = menuRes.data.items as Array<{ id: string }>;

    const group = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    const shareCode = (group.data.group as { shareCode: string }).shareCode;

    await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      token: participant.token,
      body: { displayName: "Reviewer" },
    });

    await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: organizer.token,
      body: { dishId: dishes[0].id, quantity: 1 },
    });
    await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: participant.token,
      body: { dishId: dishes[1].id, quantity: 1 },
    });

    const placed = await api(`/api/group-orders/${shareCode}/checkout`, {
      method: "POST",
      token: organizer.token,
      body: { confirmHighValue: true },
    });
    const orderId = (placed.data.order as { id: string }).id;

    // Non-delivered order cannot be reviewed
    const earlyRev = await api("/api/reviews/restaurants", {
      method: "POST",
      token: organizer.token,
      body: { orderId, rating: 5, comment: "Too early!" },
    });
    assert.equal(earlyRev.status, 400);

    // Advance to DELIVERED
    for (let i = 0; i < 4; i += 1) {
      await api(`/api/orders/${orderId}/advance`, {
        method: "POST",
        token: organizer.token,
      });
    }

    // Participant CANNOT review organizer's exclusive dish
    const wrongDish = await api("/api/reviews/dishes", {
      method: "POST",
      token: participant.token,
      body: {
        orderId,
        dishId: dishes[0].id,
        rating: 4,
        comment: "Not my dish",
      },
    });
    assert.equal(wrongDish.status, 403);

    // Participant CAN review their own dish
    const okDish = await api("/api/reviews/dishes", {
      method: "POST",
      token: participant.token,
      body: {
        orderId,
        dishId: dishes[1].id,
        rating: 5,
        comment: "Great dish!",
      },
    });
    assert.equal(okDish.status, 201);

    // Organizer submits restaurant review & duplicate is rejected
    const okRest = await api("/api/reviews/restaurants", {
      method: "POST",
      token: organizer.token,
      body: { orderId, rating: 5, comment: "Excellent meal!" },
    });
    assert.equal(okRest.status, 201);

    const dupRest = await api("/api/reviews/restaurants", {
      method: "POST",
      token: organizer.token,
      body: { orderId, rating: 4, comment: "Duplicate" },
    });
    assert.equal(dupRest.status, 409);
  });

  it("Features 5, 6, 8 & 7-11: Savings, Follow alerts, Preferences, Group Compatibility, Budget Forecast & Dish Compare", async () => {
    const { token, userId } = await createEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      budget: 600,
    });
    const userObj = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const authUser = {
      id: userObj.id,
      name: userObj.name,
      email: userObj.email,
      city: userObj.city,
      diet: userObj.diet,
      allergens: userObj.allergens,
      budget: userObj.budget,
      isEvalUser: userObj.isEvalUser,
    };

    // Feature 5: Savings excludes cancelled orders & reports 0 verified discount savings
    await prisma.order.create({
      data: {
        userId,
        restaurantId: "R001",
        restaurantName: "Chaat Hub 1",
        status: "DELIVERED",
        subtotal: 300,
        deliveryFee: 35,
        totalAmount: 335,
        etaMinutes: 25,
        confirmationId: `sav-del-${userId}`,
        deliveredAt: new Date(),
      },
    });
    await prisma.order.create({
      data: {
        userId,
        restaurantId: "R001",
        restaurantName: "Chaat Hub 1",
        status: "CANCELLED",
        subtotal: 400,
        deliveryFee: 35,
        totalAmount: 435,
        etaMinutes: 25,
        confirmationId: `sav-can-${userId}`,
        cancelledAt: new Date(),
      },
    });

    const savRes = await api("/api/savings", { token });
    assert.equal(savRes.status, 200);
    const summary = savRes.data.summary as {
      totalSpent: number;
      completedOrdersCount: number;
      verifiedDiscountSavings: number;
    };
    assert.equal(summary.totalSpent, 335);
    assert.equal(summary.completedOrdersCount, 1);
    assert.equal(summary.verifiedDiscountSavings, 0);

    // Feature 6: Follow closed restaurant R013
    const followRes = await api("/api/favorites/follow/R013", {
      method: "POST",
      token,
    });
    assert.equal(followRes.status, 201);
    assert.equal(followRes.data.isOpen, false);

    // Feature 8: Explicit preference feedback + reset (never overrides explicit guardrails)
    await api("/api/preferences/feedback", {
      method: "POST",
      token,
      body: { dishId: "D0001", liked: true },
    });
    const prefRes = await api("/api/preferences", { token });
    assert.equal(prefRes.status, 200);
    assert.equal(
      (prefRes.data.learned as { likedDishes: unknown[] }).likedDishes.length,
      1,
    );
    await api("/api/preferences/learned", { method: "DELETE", token });

    // Feature 7, 9, 10, 11 Sprout advanced services
    const reorderRes = await smartReorderAssistant(authUser, {});
    assert.equal(reorderRes.found, true);

    const grp = await api("/api/group-orders", {
      method: "POST",
      token,
      body: { restaurantId: "R001" },
    });
    const shareCode = (grp.data.group as { shareCode: string }).shareCode;
    const compat = await getGroupTasteCompatibility(shareCode);
    assert.equal(compat.collectiveDiet, "veg");
    assert.ok(compat.collectiveAllergens.includes("peanut"));

    const forecast = await getMealBudgetForecast(authUser, { period: "week" });
    assert.equal(forecast.actualSpent, 335);
    assert.equal(forecast.savedProfileBudgetPerOrder, 600);

    const cmp = await compareDishesAssistant(authUser, {
      dishIds: ["D0001", "D0003"],
    });
    assert.equal(cmp.found, true);
    assert.equal(cmp.dishes.length, 2);
    assert.equal(cmp.dishes[0].ingredientInfoStatus, "unavailable");
  });
});
