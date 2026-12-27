import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import {
  buildDishTransparency,
  buildRecommendationExplanation,
} from "../src/services/guardrails.service";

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

describe("Group Order Corrections + Features 6-10", () => {
  it("Group Order appears in both organizer and participant order history with single canonical Order and progressing lifecycle", async () => {
    const organizer = await createEvalToken({ diet: "nonveg", budget: 2000 });
    const participant = await createEvalToken({ diet: "nonveg", budget: 2000 });

    const menuRes = await api("/api/restaurants/R001/menu", {
      token: organizer.token,
    });
    assert.equal(menuRes.status, 200);
    const dishes = menuRes.data.items as Array<{ id: string; price: number }>;
    assert.ok(dishes.length >= 2);

    const created = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    assert.equal(created.status, 201);
    const shareCode = (created.data.group as { shareCode: string }).shareCode;

    const joined = await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      token: participant.token,
      body: { displayName: "Sri Vishnu" },
    });
    assert.equal(joined.status, 200);

    const add1 = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: organizer.token,
      body: { dishId: dishes[0].id, quantity: 1 },
    });
    assert.equal(add1.status, 200);

    const add2 = await api(`/api/group-orders/${shareCode}/items`, {
      method: "POST",
      token: participant.token,
      body: { dishId: dishes[1].id, quantity: 2 },
    });
    assert.equal(add2.status, 200);

    const checkout = await api(`/api/group-orders/${shareCode}/checkout`, {
      method: "POST",
      token: organizer.token,
      body: { confirmHighValue: true },
    });
    assert.equal(checkout.status, 201);
    const placedOrder = checkout.data.order as { id: string; status: string };
    assert.equal(placedOrder.status, "PLACED");

    // Verify single canonical Order in DB
    const dbCount = await prisma.order.count({
      where: { id: placedOrder.id },
    });
    assert.equal(dbCount, 1);

    // Both organizer and participant see the same Order ID
    const orgOrders = await api("/api/orders", { token: organizer.token });
    const partOrders = await api("/api/orders", { token: participant.token });
    assert.equal(orgOrders.status, 200);
    assert.equal(partOrders.status, 200);

    const orgMatch = (
      orgOrders.data.orders as Array<{
        id: string;
        groupInfo: { role: string } | null;
      }>
    ).find((o) => o.id === placedOrder.id);
    const partMatch = (
      partOrders.data.orders as Array<{
        id: string;
        groupInfo: {
          role: string;
          myItems: Array<{ dishId: string; quantity: number }>;
          mySubtotal: number;
        } | null;
      }>
    ).find((o) => o.id === placedOrder.id);

    assert.ok(orgMatch);
    assert.equal(orgMatch.groupInfo?.role, "organizer");
    assert.ok(partMatch);
    assert.equal(partMatch.groupInfo?.role, "participant");
    assert.equal(partMatch.groupInfo?.myItems.length, 1);
    assert.equal(partMatch.groupInfo?.myItems[0].dishId, dishes[1].id);
    assert.equal(partMatch.groupInfo?.myItems[0].quantity, 2);
    assert.equal(partMatch.groupInfo?.mySubtotal, dishes[1].price * 2);

    // Participant cannot cancel organizer's group order
    const partCancel = await api(`/api/orders/${placedOrder.id}/cancel`, {
      method: "POST",
      token: participant.token,
      body: { reason: "Unauthorized" },
    });
    assert.equal(partCancel.status, 404);

    // Lifecycle progression is reflected for both organizer and participant
    const adv = await api(`/api/orders/${placedOrder.id}/advance`, {
      method: "POST",
      token: organizer.token,
    });
    assert.equal(adv.status, 200);
    assert.equal((adv.data.order as { status: string }).status, "ACCEPTED");

    const partTrack = await api(`/api/orders/${placedOrder.id}`, {
      token: participant.token,
    });
    assert.equal(partTrack.status, 200);
    assert.equal(
      (partTrack.data.order as { status: string }).status,
      "ACCEPTED",
    );
  });

  it("Live Group Dining Poll supports creation, participant voting, duplicate-vote protection, and organizer finalization", async () => {
    const organizer = await createEvalToken({ diet: "veg", budget: 1000 });
    const participant = await createEvalToken({ diet: "veg", budget: 1000 });
    const outsider = await createEvalToken({ diet: "veg", budget: 1000 });

    const created = await api("/api/group-orders", {
      method: "POST",
      token: organizer.token,
      body: { restaurantId: "R001" },
    });
    const shareCode = (created.data.group as { shareCode: string }).shareCode;

    await api(`/api/group-orders/${shareCode}/join`, {
      method: "POST",
      token: participant.token,
      body: { displayName: "Friend" },
    });

    const started = await api(`/api/group-orders/${shareCode}/poll`, {
      method: "POST",
      token: organizer.token,
      body: { title: "Dinner Poll" },
    });
    assert.equal(started.status, 201);
    const poll = started.data.poll as {
      options: Array<{ id: string }>;
    };
    assert.ok(poll.options.length >= 2);

    // Outsider cannot vote
    const outsiderVote = await api(`/api/group-orders/${shareCode}/poll/vote`, {
      method: "POST",
      token: outsider.token,
      body: { optionId: poll.options[0].id },
    });
    assert.equal(outsiderVote.status, 401);

    // Participant votes twice (upsert prevents duplicates)
    const v1 = await api(`/api/group-orders/${shareCode}/poll/vote`, {
      method: "POST",
      token: participant.token,
      body: { optionId: poll.options[0].id, preferredBudget: 400 },
    });
    assert.equal(v1.status, 200);
    const v2 = await api(`/api/group-orders/${shareCode}/poll/vote`, {
      method: "POST",
      token: participant.token,
      body: { optionId: poll.options[1].id, preferredBudget: 350 },
    });
    assert.equal(v2.status, 200);
    assert.equal((v2.data.poll as { votedCount: number }).votedCount, 1);

    // Participant cannot finalize
    const partFinalize = await api(
      `/api/group-orders/${shareCode}/poll/finalize`,
      { method: "POST", token: participant.token },
    );
    assert.equal(partFinalize.status, 403);

    // Organizer finalizes
    const orgFinalize = await api(
      `/api/group-orders/${shareCode}/poll/finalize`,
      { method: "POST", token: organizer.token },
    );
    assert.equal(orgFinalize.status, 200);
    assert.equal(
      (orgFinalize.data.poll as { status: string }).status,
      "FINALIZED",
    );
  });

  it("Food Passport counts only DELIVERED orders, excludes cancelled/unplaced, and persists achievements without duplicates", async () => {
    const { token, userId } = await createEvalToken({
      diet: "nonveg",
      budget: 2000,
    });

    // Empty passport initially
    const initial = await api("/api/passport", { token });
    assert.equal(initial.status, 200);
    const p0 = initial.data.passport as {
      stats: { completedOrdersCount: number; restaurantsVisitedCount: number };
      achievements: Array<{ key: string; unlocked: boolean }>;
    };
    assert.equal(p0.stats.completedOrdersCount, 0);
    assert.ok(p0.achievements.every((a) => !a.unlocked));

    // Create 5 DELIVERED orders across 5 distinct restaurants + 1 CANCELLED order
    const restaurants = await prisma.restaurant.findMany({
      take: 6,
      include: { dishes: { take: 1 } },
    });
    assert.ok(restaurants.length >= 6);

    for (let i = 0; i < 5; i += 1) {
      const r = restaurants[i];
      const d = r.dishes[0];
      await prisma.order.create({
        data: {
          userId,
          restaurantId: r.id,
          restaurantName: r.name,
          status: "DELIVERED",
          subtotal: d.price,
          deliveryFee: 30,
          totalAmount: d.price + 30,
          etaMinutes: 25,
          confirmationId: `passport-test-${userId}-${i}`,
          deliveredAt: new Date(),
          items: {
            create: [
              {
                dishId: d.id,
                dishName: d.name,
                unitPrice: d.price,
                quantity: 1,
                lineTotal: d.price,
              },
            ],
          },
        },
      });
    }

    // Cancelled order at 6th restaurant must NOT count
    const cancelledRest = restaurants[5];
    const cancelledDish = cancelledRest.dishes[0];
    await prisma.order.create({
      data: {
        userId,
        restaurantId: cancelledRest.id,
        restaurantName: cancelledRest.name,
        status: "CANCELLED",
        subtotal: cancelledDish.price,
        deliveryFee: 30,
        totalAmount: cancelledDish.price + 30,
        etaMinutes: 25,
        confirmationId: `passport-cancelled-${userId}`,
        cancelledAt: new Date(),
        items: {
          create: [
            {
              dishId: cancelledDish.id,
              dishName: cancelledDish.name,
              unitPrice: cancelledDish.price,
              quantity: 1,
              lineTotal: cancelledDish.price,
            },
          ],
        },
      },
    });

    const afterRes = await api("/api/passport", { token });
    assert.equal(afterRes.status, 200);
    const p1 = afterRes.data.passport as {
      stats: { completedOrdersCount: number; restaurantsVisitedCount: number };
      achievements: Array<{ key: string; unlocked: boolean; earnedAt: string | null }>;
    };
    assert.equal(p1.stats.completedOrdersCount, 5);
    assert.equal(p1.stats.restaurantsVisitedCount, 5);
    const explorer = p1.achievements.find((a) => a.key === "explorer");
    assert.equal(explorer?.unlocked, true);
    assert.ok(explorer?.earnedAt);

    // Repeat call must not create duplicate achievement rows
    await api("/api/passport", { token });
    const achCount = await prisma.userAchievement.count({
      where: { userId, achievementKey: "explorer" },
    });
    assert.equal(achCount, 1);
  });

  it("Allergen Transparency, Recommendation Explanation & Map Coordinates return verified non-fabricated data", async () => {
    const conflict = buildDishTransparency(
      {
        id: "D1",
        name: "Peanut Curry",
        vegType: "veg",
        jainFriendly: false,
        allergens: ["peanut"],
        price: 200,
      },
      { diet: "veg", allergens: ["peanut"], maxBudget: 500 },
    );
    assert.equal(conflict.allergenSafe, false);
    assert.equal(conflict.ingredientInfoStatus, "unavailable");
    assert.ok(conflict.summary.includes("peanut"));

    const unknownAllergens = buildDishTransparency(
      {
        id: "D2",
        name: "Mystery Dish",
        vegType: "veg",
        jainFriendly: false,
        allergens: null,
        price: 200,
      },
      { diet: "veg", allergens: ["peanut"], maxBudget: 500 },
    );
    assert.equal(unknownAllergens.allergenSafe, false);
    assert.equal(unknownAllergens.allergenInfoStatus, "unavailable");

    const why = buildRecommendationExplanation(
      {
        id: "D3",
        name: "Paneer Tikka",
        vegType: "veg",
        jainFriendly: true,
        allergens: ["dairy"],
        price: 260,
        spiceLevel: 4,
      },
      { name: "Spice Garden", isOpen: true, cuisine: "North Indian" },
      { diet: "veg", allergens: ["peanut"], budget: 500 },
      { maxPrice: 300, minSpice: 3, cuisine: "North Indian" },
    );
    assert.ok(why.reasons.some((r) => r.includes("veg")));
    assert.ok(why.reasons.some((r) => r.includes("₹300")));
    assert.ok(why.reasons.some((r) => r.includes("Spice level 4/5")));
    assert.ok(why.unavailableData.length > 0);

    // Real API returns verified coordinates for map
    const restRes = await api("/api/restaurants?city=Bengaluru&limit=5");
    assert.equal(restRes.status, 200);
    const rests = restRes.data.items as Array<{ lat: number; lng: number }>;
    assert.ok(rests.length > 0);
    for (const r of rests) {
      assert.equal(typeof r.lat, "number");
      assert.equal(typeof r.lng, "number");
      assert.ok(Number.isFinite(r.lat) && Number.isFinite(r.lng));
    }
  });
});
