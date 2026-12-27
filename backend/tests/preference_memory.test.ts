import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { verifyAuthToken } from "../src/lib/jwt";
import { prisma } from "../src/lib/prisma";
import { createEvalTokenUser } from "../src/services/auth.service";
import {
  getOrderPreferenceMemory,
  smartReorderAssistant,
} from "../src/services/sproutAdvanced.service";

const createdUserIds: string[] = [];

async function makeTempUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}) {
  const { token } = await createEvalTokenUser(profile);
  const { sub } = verifyAuthToken(token);
  createdUserIds.push(sub);
  return prisma.user.findUniqueOrThrow({ where: { id: sub } });
}

describe("G2 Preference Memory from Past Orders", () => {
  let openRestA: { id: string; name: string; dishes: Array<{ id: string; name: string; price: number; vegType: string; allergens: string[]; jainFriendly: boolean }> };
  let openRestB: { id: string; name: string; dishes: Array<{ id: string; name: string; price: number; vegType: string; allergens: string[]; jainFriendly: boolean }> };
  let closedRest: { id: string; name: string; dishes: Array<{ id: string; name: string; price: number }> } | null = null;

  before(async () => {
    const rests = await prisma.restaurant.findMany({
      where: { isOpen: true },
      include: { dishes: true },
      take: 30,
    });
    const withVegAndNonVeg = rests.filter(
      (r) =>
        r.dishes.some((d) => d.vegType === "veg" && d.allergens.length === 0) &&
        r.dishes.length >= 2,
    );
    assert.ok(withVegAndNonVeg.length >= 2, "Need at least 2 open restaurants");
    openRestA = withVegAndNonVeg[0];
    openRestB = withVegAndNonVeg[1];

    closedRest = await prisma.restaurant.findFirst({
      where: { isOpen: false },
      include: { dishes: { take: 1 } },
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it("retrieves most frequent restaurant, usual dishes, and isolates memory per user", async () => {
    const userA = await makeTempUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 2000,
    });
    const userB = await makeTempUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const dishA1 = openRestA.dishes.find((d) => d.vegType === "veg" && d.allergens.length === 0)!;
    const dishB1 = openRestB.dishes.find((d) => d.vegType === "veg" && d.allergens.length === 0)!;

    const now = Date.now();
    // User A orders dishA1 from openRestA twice (usual), plus once from openRestB
    for (let i = 0; i < 2; i += 1) {
      await prisma.order.create({
        data: {
          userId: userA.id,
          restaurantId: openRestA.id,
          restaurantName: openRestA.name,
          confirmationId: `test-conf-${crypto.randomUUID()}`,
          status: "DELIVERED",
          subtotal: dishA1.price,
          deliveryFee: 30,
          totalAmount: dishA1.price + 30,
          etaMinutes: 25,
          placedAt: new Date(now - (i + 2) * 3600_000),
          deliveredAt: new Date(now - (i + 1) * 3600_000),
          items: {
            create: {
              dishId: dishA1.id,
              dishName: dishA1.name,
              unitPrice: dishA1.price,
              quantity: 1,
              lineTotal: dishA1.price,
            },
          },
        },
      });
    }
    await prisma.order.create({
      data: {
        userId: userA.id,
        restaurantId: openRestB.id,
        restaurantName: openRestB.name,
        confirmationId: `test-conf-${crypto.randomUUID()}`,
        status: "DELIVERED",
        subtotal: dishB1.price,
        deliveryFee: 30,
        totalAmount: dishB1.price + 30,
        etaMinutes: 28,
        placedAt: new Date(now - 600_000),
        deliveredAt: new Date(now - 300_000),
        items: {
          create: {
            dishId: dishB1.id,
            dishName: dishB1.name,
            unitPrice: dishB1.price,
            quantity: 1,
            lineTotal: dishB1.price,
          },
        },
      },
    });

    const memA = await getOrderPreferenceMemory(userA.id);
    assert.equal(memA.totalEligibleOrders, 3);
    assert.equal(memA.mostFrequentRestaurant?.restaurantId, openRestA.id);
    assert.equal(memA.mostFrequentRestaurant?.orderCount, 2);
    assert.equal(memA.topDishes[0].dishId, dishA1.id);
    assert.equal(memA.topDishes[0].orderCount, 2);
    assert.equal(memA.lastOrderSummary?.restaurantId, openRestB.id);

    // Lookup "usual from <restaurantA>" picks openRestA and requires confirmation
    const usual = await smartReorderAssistant(userA, {
      restaurantQuery: openRestA.name,
    });
    assert.equal(usual.found, true);
    assert.equal(usual.ambiguous, false);
    assert.equal(usual.selectionBasis, "most_frequent_at_restaurant");
    assert.equal(usual.requiresConfirmationBeforeOrder, true);
    assert.equal(usual.plan?.restaurant.id, openRestA.id);
    assert.equal(usual.plan?.eligibleItems[0].dishId, dishA1.id);

    // User B MUST see zero orders and cannot access User A's order ID
    const memB = await getOrderPreferenceMemory(userB.id);
    assert.equal(memB.totalEligibleOrders, 0);
    assert.equal(memB.mostFrequentRestaurant, null);
    const crossUser = await smartReorderAssistant(userB, {
      orderId: memA.lastOrderSummary!.orderId,
    });
    assert.equal(crossUser.found, false);
  });

  it("flags ambiguity when multiple distinct past orders at the same restaurant tie", async () => {
    const user = await makeTempUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 2000,
    });
    const [d1, d2] = openRestA.dishes;
    const now = Date.now();

    for (const [offset, dish] of [
      [1, d1],
      [2, d2],
    ] as const) {
      await prisma.order.create({
        data: {
          userId: user.id,
          restaurantId: openRestA.id,
          restaurantName: openRestA.name,
          confirmationId: `test-conf-${crypto.randomUUID()}`,
          status: "DELIVERED",
          subtotal: dish.price,
          deliveryFee: 30,
          totalAmount: dish.price + 30,
          etaMinutes: 25,
          placedAt: new Date(now - offset * 3600_000),
          deliveredAt: new Date(now - offset * 1800_000),
          items: {
            create: {
              dishId: dish.id,
              dishName: dish.name,
              unitPrice: dish.price,
              quantity: 1,
              lineTotal: dish.price,
            },
          },
        },
      });
    }

    const res = await smartReorderAssistant(user, {
      restaurantQuery: openRestA.name,
    });
    assert.equal(res.found, true);
    assert.equal(res.ambiguous, true);
    assert.equal(res.candidates.length, 2);
    assert.equal(res.requiresConfirmationBeforeOrder, true);
  });

  it("revalidates price changes, missing dishes, diet/allergen restrictions, and budget", async () => {
    const user = await makeTempUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 100, // Deliberately low to verify budget warning
    });

    const safeDish = openRestA.dishes.find(
      (d) => d.vegType === "veg" && d.allergens.length === 0,
    )!;
    const unsafeDish = await prisma.dish.findFirst({
      where: {
        restaurantId: openRestA.id,
        OR: [{ vegType: "nonveg" }, { allergens: { has: "peanut" } }],
      },
    });

    const order = await prisma.order.create({
      data: {
        userId: user.id,
        restaurantId: openRestA.id,
        restaurantName: openRestA.name,
        confirmationId: `test-conf-${crypto.randomUUID()}`,
        status: "DELIVERED",
        subtotal: Math.max(10, safeDish.price - 25),
        deliveryFee: 30,
        totalAmount: Math.max(40, safeDish.price + 5),
        etaMinutes: 25,
        items: {
          create: [
            {
              dishId: safeDish.id,
              dishName: safeDish.name,
              unitPrice: Math.max(10, safeDish.price - 25), // Simulate historical price diff
              quantity: 1,
              lineTotal: Math.max(10, safeDish.price - 25),
            },
            {
              dishId: "D_REMOVED_9999",
              dishName: "Removed Seasonal Special",
              unitPrice: 120,
              quantity: 1,
              lineTotal: 120,
            },
            ...(unsafeDish
              ? [
                  {
                    dishId: unsafeDish.id,
                    dishName: unsafeDish.name,
                    unitPrice: unsafeDish.price,
                    quantity: 1,
                    lineTotal: unsafeDish.price,
                  },
                ]
              : []),
          ],
        },
      },
    });

    const res = await smartReorderAssistant(user, { orderId: order.id });
    assert.equal(res.found, true);
    assert.equal(res.requiresConfirmationBeforeOrder, true);
    assert.equal(res.plan?.eligibleItems.length, 1);
    assert.equal(res.plan?.eligibleItems[0].dishId, safeDish.id);
    assert.equal(res.plan?.eligibleItems[0].priceChanged, true);
    assert.ok(
      res.plan?.excludedItems.some((e) => e.dishId === "D_REMOVED_9999"),
      "Removed dish must be excluded",
    );
    if (unsafeDish) {
      assert.ok(
        res.plan?.excludedItems.some((e) => e.dishId === unsafeDish.id),
        "Dish violating current diet/allergens must be excluded",
      );
    }
    // Check budget warning when current total > ₹100
    if ((res.plan?.currentTotal ?? 0) > user.budget) {
      assert.equal(res.exceedsBudget, true);
    }

    // Also confirm no order or cart mutation occurred automatically
    const cart = await prisma.cart.findUnique({ where: { userId: user.id } });
    assert.equal(cart, null, "Preference memory must never mutate cart automatically");
    const orderCount = await prisma.order.count({ where: { userId: user.id } });
    assert.equal(orderCount, 1, "Preference memory must never place an order automatically");
  });

  it("blocks reordering from a currently closed restaurant", async () => {
    if (!closedRest || closedRest.dishes.length === 0) return;
    const user = await makeTempUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 2000,
    });
    const d = closedRest.dishes[0];
    const order = await prisma.order.create({
      data: {
        userId: user.id,
        restaurantId: closedRest.id,
        restaurantName: closedRest.name,
        confirmationId: `test-conf-${crypto.randomUUID()}`,
        status: "DELIVERED",
        subtotal: d.price,
        deliveryFee: 30,
        totalAmount: d.price + 30,
        etaMinutes: 25,
        items: {
          create: {
            dishId: d.id,
            dishName: d.name,
            unitPrice: d.price,
            quantity: 1,
            lineTotal: d.price,
          },
        },
      },
    });
    const res = await smartReorderAssistant(user, { orderId: order.id });
    assert.equal(res.found, true);
    assert.equal(res.plan?.canReorder, false);
    assert.equal(res.plan?.eligibleItems.length, 0);
    assert.equal(res.plan?.excludedItems.length, 1);
  });
});
