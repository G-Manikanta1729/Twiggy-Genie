import type { DietType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { badRequest, notFound } from "../lib/errors";
import type { AuthenticatedUser } from "../middleware/auth";
import { validateReorder } from "./favorites.service";
import {
  buildDishTransparency,
  evaluateDishGuardrails,
} from "./guardrails.service";

function normalizeRestaurantName(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function getOrderPreferenceMemory(userId: string) {
  const orders = await prisma.order.findMany({
    where: { userId, status: { not: "CANCELLED" } },
    orderBy: { placedAt: "desc" },
    take: 50,
    include: {
      restaurant: {
        select: { id: true, name: true, city: true, cuisine: true, isOpen: true },
      },
      items: true,
    },
  });

  if (orders.length === 0) {
    return {
      totalEligibleOrders: 0,
      mostFrequentRestaurant: null,
      lastOrderSummary: null,
      topDishes: [] as Array<{
        dishId: string;
        dishName: string;
        restaurantId: string;
        restaurantName: string;
        orderCount: number;
        totalQuantity: number;
      }>,
      usualByRestaurant: [] as Array<{
        restaurantId: string;
        restaurantName: string;
        cuisine: string;
        isOpen: boolean;
        orderCount: number;
        topDishNames: string[];
        lastOrderId: string;
        lastOrderedAt: string;
      }>,
    };
  }

  const restaurantStats = new Map<
    string,
    {
      restaurantId: string;
      restaurantName: string;
      cuisine: string;
      isOpen: boolean;
      orderCount: number;
      lastOrderId: string;
      lastOrderedAt: Date;
      dishCounts: Map<string, { dishName: string; qty: number }>;
    }
  >();

  const dishStats = new Map<
    string,
    {
      dishId: string;
      dishName: string;
      restaurantId: string;
      restaurantName: string;
      orderCount: number;
      totalQuantity: number;
    }
  >();

  for (const order of orders) {
    let rEntry = restaurantStats.get(order.restaurantId);
    if (!rEntry) {
      rEntry = {
        restaurantId: order.restaurantId,
        restaurantName: order.restaurant.name,
        cuisine: order.restaurant.cuisine,
        isOpen: order.restaurant.isOpen,
        orderCount: 0,
        lastOrderId: order.id,
        lastOrderedAt: order.placedAt,
        dishCounts: new Map(),
      };
      restaurantStats.set(order.restaurantId, rEntry);
    }
    rEntry.orderCount += 1;

    for (const item of order.items) {
      const rDish = rEntry.dishCounts.get(item.dishId);
      if (rDish) {
        rDish.qty += item.quantity;
      } else {
        rEntry.dishCounts.set(item.dishId, {
          dishName: item.dishName,
          qty: item.quantity,
        });
      }

      const dEntry = dishStats.get(item.dishId);
      if (dEntry) {
        dEntry.orderCount += 1;
        dEntry.totalQuantity += item.quantity;
      } else {
        dishStats.set(item.dishId, {
          dishId: item.dishId,
          dishName: item.dishName,
          restaurantId: order.restaurantId,
          restaurantName: order.restaurant.name,
          orderCount: 1,
          totalQuantity: item.quantity,
        });
      }
    }
  }

  const sortedRestaurants = Array.from(restaurantStats.values()).sort(
    (a, b) =>
      b.orderCount - a.orderCount ||
      b.lastOrderedAt.getTime() - a.lastOrderedAt.getTime(),
  );

  const usualByRestaurant = sortedRestaurants.slice(0, 6).map((r) => ({
    restaurantId: r.restaurantId,
    restaurantName: r.restaurantName,
    cuisine: r.cuisine,
    isOpen: r.isOpen,
    orderCount: r.orderCount,
    topDishNames: Array.from(r.dishCounts.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 3)
      .map((d) => d.dishName),
    lastOrderId: r.lastOrderId,
    lastOrderedAt: r.lastOrderedAt.toISOString(),
  }));

  const topDishes = Array.from(dishStats.values())
    .sort((a, b) => b.orderCount - a.orderCount || b.totalQuantity - a.totalQuantity)
    .slice(0, 8);

  const latest = orders[0]!;

  return {
    totalEligibleOrders: orders.length,
    mostFrequentRestaurant: usualByRestaurant[0] ?? null,
    lastOrderSummary: {
      orderId: latest.id,
      restaurantId: latest.restaurantId,
      restaurantName: latest.restaurant.name,
      cuisine: latest.restaurant.cuisine,
      status: latest.status,
      totalAmount: latest.totalAmount,
      placedAt: latest.placedAt.toISOString(),
      items: latest.items.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        quantity: i.quantity,
        historicalUnitPrice: i.unitPrice,
      })),
    },
    topDishes,
    usualByRestaurant,
  };
}

export async function smartReorderAssistant(
  user: AuthenticatedUser,
  input: { orderId?: string; restaurantQuery?: string },
) {
  const memory = await getOrderPreferenceMemory(user.id);
  const allCandidateOrders = await prisma.order.findMany({
    where: { userId: user.id, status: { not: "CANCELLED" } },
    orderBy: { placedAt: "desc" },
    take: 50,
    include: {
      restaurant: { select: { id: true, name: true, cuisine: true, isOpen: true } },
      items: true,
    },
  });

  if (allCandidateOrders.length === 0) {
    return {
      found: false,
      ambiguous: false,
      message: "You have no previous eligible orders to reorder yet.",
      preferenceMemory: memory,
    };
  }

  let matchingOrders = allCandidateOrders;
  if (input.orderId) {
    matchingOrders = allCandidateOrders.filter((o) => o.id === input.orderId);
  } else if (input.restaurantQuery?.trim()) {
    const q = normalizeRestaurantName(input.restaurantQuery);
    const tokens = q.split(" ").filter((t) => t.length >= 2);
    matchingOrders = allCandidateOrders.filter((o) => {
      const rNorm = normalizeRestaurantName(o.restaurant.name);
      if (rNorm.includes(q) || q.includes(rNorm)) return true;
      return tokens.length > 0 && tokens.every((t) => rNorm.includes(t));
    });
  }

  if (matchingOrders.length === 0) {
    return {
      found: false,
      ambiguous: false,
      message: input.restaurantQuery
        ? `No past orders matched "${input.restaurantQuery}".`
        : "No matching previous order was found for your account.",
      preferenceMemory: memory,
    };
  }

  // Group identical item signatures so we detect "your usual" vs genuinely ambiguous history
  const signatureCounts = new Map<
    string,
    {
      count: number;
      latestOrder: (typeof matchingOrders)[number];
      signature: string;
    }
  >();

  for (const order of matchingOrders) {
    const sig = order.items
      .map((i) => `${i.dishId}x${i.quantity}`)
      .sort()
      .join("|");
    const key = `${order.restaurantId}::${sig}`;
    const existing = signatureCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      signatureCounts.set(key, { count: 1, latestOrder: order, signature: key });
    }
  }

  const ranked = Array.from(signatureCounts.values()).sort(
    (a, b) =>
      b.count - a.count ||
      (a.latestOrder.status === "DELIVERED" ? -1 : 0) -
        (b.latestOrder.status === "DELIVERED" ? -1 : 0) ||
      b.latestOrder.placedAt.getTime() - a.latestOrder.placedAt.getTime(),
  );

  // If the user asked for a specific restaurant's "usual" (without an explicit orderId) and
  // has multiple distinct past orders tied at the same top frequency, flag ambiguity so Sprout asks.
  const topEntry = ranked[0]!;
  const secondEntry = ranked[1];
  const isAmbiguous =
    Boolean(input.restaurantQuery?.trim()) &&
    !input.orderId &&
    secondEntry !== undefined &&
    topEntry.count === secondEntry.count;

  const targetOrder = topEntry.latestOrder;
  const plan = await validateReorder(user, targetOrder.id);
  const exceedsBudget = plan.currentTotal > user.budget;

  return {
    found: true,
    ambiguous: isAmbiguous,
    selectionBasis: input.orderId
      ? "explicit_order_id"
      : input.restaurantQuery?.trim()
        ? topEntry.count > 1
          ? "most_frequent_at_restaurant"
          : "latest_at_restaurant"
        : topEntry.count > 1
          ? "most_frequent_overall"
          : "latest_order",
    timesOrdered: topEntry.count,
    candidates: isAmbiguous
      ? ranked.slice(0, 4).map((c) => ({
          orderId: c.latestOrder.id,
          restaurantName: c.latestOrder.restaurant.name,
          items: c.latestOrder.items.map((i) => `${i.quantity}x ${i.dishName}`),
          orderedTimes: c.count,
          lastOrderedAt: c.latestOrder.placedAt.toISOString(),
        }))
      : [],
    plan,
    exceedsBudget,
    userBudget: user.budget,
    requiresConfirmationBeforeOrder: true,
    preferenceMemory: memory,
    note: isAmbiguous
      ? "You have multiple different past orders at this restaurant. Please confirm which one you would like me to preview before adding anything to your cart."
      : exceedsBudget
        ? `Estimated reorder total (₹${plan.currentTotal}) exceeds your current budget (₹${user.budget}). Confirm with the user before adding or previewing.`
        : "Historical orders are preferences only — review eligible items, exclusions, and current prices, add to cart only on user confirmation, always run preview_order, and wait for explicit approval before placing an order.",
  };
}

export async function getGroupTasteCompatibility(shareCode: string) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      organizer: {
        select: { id: true, name: true, city: true, diet: true, allergens: true, budget: true },
      },
      participants: {
        select: { id: true, userId: true, displayName: true, isOrganizer: true },
      },
      poll: {
        include: {
          votes: true,
        },
      },
    },
  });

  if (!group) throw notFound("Group order session not found");

  const userIds = group.participants
    .map((p) => p.userId)
    .filter((id): id is string => Boolean(id));
  const participantUsers =
    userIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, diet: true, allergens: true, budget: true },
        })
      : [];

  const allDiets: DietType[] = [
    group.organizer.diet,
    ...participantUsers.map((u) => u.diet),
    ...(group.poll?.votes
      .map((v) => v.preferredDiet)
      .filter((d): d is DietType => Boolean(d)) ?? []),
  ];

  // Strictest diet across all participants
  const collectiveDiet: DietType = allDiets.includes("jain")
    ? "jain"
    : allDiets.includes("veg")
      ? "veg"
      : allDiets.includes("eggetarian")
        ? "eggetarian"
        : "nonveg";

  // Union of ALL participants' allergens (never overridden by popularity)
  const collectiveAllergens = Array.from(
    new Set([
      ...group.organizer.allergens,
      ...participantUsers.flatMap((u) => u.allergens),
    ]),
  ).sort();

  const allBudgets = [
    group.organizer.budget,
    ...participantUsers.map((u) => u.budget),
    ...(group.poll?.votes
      .map((v) => v.preferredBudget)
      .filter((b): b is number => typeof b === "number") ?? []),
  ];
  const minBudget = Math.min(...allBudgets);

  const sharedCuisines = Array.from(
    new Set(
      group.poll?.votes
        .map((v) => v.preferredCuisine)
        .filter((c): c is string => Boolean(c)) ?? [],
    ),
  );

  const openRestaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: group.organizer.city, mode: "insensitive" },
      isOpen: true,
    },
    include: { dishes: true },
    orderBy: { rating: "desc" },
    take: 25,
  });

  const compatibleRestaurants = openRestaurants
    .map((rest) => {
      const safeDishes = rest.dishes.filter(
        (d) =>
          evaluateDishGuardrails(d, {
            diet: collectiveDiet,
            allergens: collectiveAllergens,
            maxBudget: minBudget,
          }).safe,
      );
      if (safeDishes.length === 0) return null;
      return {
        restaurantId: rest.id,
        name: rest.name,
        cuisine: rest.cuisine,
        rating: rest.rating,
        compatibleDishCount: safeDishes.length,
        sampleSafeDishes: safeDishes.slice(0, 3).map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
        })),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .slice(0, 5);

  return {
    shareCode,
    participantCount: group.participants.length,
    collectiveDiet,
    collectiveAllergens,
    lowestParticipantBudget: minBudget,
    sharedCuisines,
    compatibleRestaurants,
    uncertaintyNote:
      "Full ingredient lists are unavailable in the catalogue; compatibility is enforced strictly against recorded allergens and dietary categories.",
  };
}

export async function getMealBudgetForecast(
  user: AuthenticatedUser,
  input: { period?: "week" | "month"; targetBudget?: number },
) {
  const period = input.period ?? "week";
  const now = new Date();
  const periodStart = new Date(now);
  if (period === "week") {
    periodStart.setDate(now.getDate() - 7);
  } else {
    periodStart.setDate(1);
    periodStart.setHours(0, 0, 0, 0);
  }

  const deliveredInPeriod = await prisma.order.findMany({
    where: {
      userId: user.id,
      status: "DELIVERED",
      deliveredAt: { gte: periodStart },
    },
    select: { totalAmount: true, deliveredAt: true },
  });

  const actualSpent = deliveredInPeriod.reduce(
    (sum, o) => sum + o.totalAmount,
    0,
  );
  const orderCount = deliveredInPeriod.length;
  const averageOrderValue =
    orderCount > 0 ? Math.round(actualSpent / orderCount) : null;

  const budgetLimit = input.targetBudget ?? user.budget * (period === "week" ? 7 : 30);
  const remainingBudget = Math.max(0, budgetLimit - actualSpent);
  const overBudgetBy = Math.max(0, actualSpent - budgetLimit);

  const daysRemaining =
    period === "week"
      ? 7
      : Math.max(
          1,
          new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() -
            now.getDate() +
            1,
        );
  const suggestedMealBudget = Math.max(
    0,
    Math.floor(remainingBudget / daysRemaining),
  );

  return {
    period,
    budgetLimit,
    actualSpent,
    completedOrdersInPeriod: orderCount,
    remainingBudget,
    overBudgetBy,
    averageOrderValue,
    suggestedPerMealBudget: suggestedMealBudget,
    savedProfileBudgetPerOrder: user.budget,
    assumptionNote:
      "Actual spending includes only verified DELIVERED orders. Suggested per-meal budget divides your remaining limit across remaining days and does not modify your saved profile budget.",
  };
}

export async function compareDishesAssistant(
  user: AuthenticatedUser | undefined,
  input: { dishIds?: string[]; dishNames?: string[] },
) {
  const ids = input.dishIds ?? [];
  const names = input.dishNames ?? [];
  if (ids.length === 0 && names.length === 0) {
    throw badRequest("Provide at least two dish IDs or dish names to compare.");
  }

  const dishes = await prisma.dish.findMany({
    where: {
      OR: [
        ...(ids.length > 0 ? [{ id: { in: ids } }] : []),
        ...names.map((n) => ({
          name: { contains: n.trim(), mode: "insensitive" as const },
        })),
      ],
    },
    include: {
      restaurant: {
        select: { id: true, name: true, city: true, cuisine: true, isOpen: true },
      },
    },
    take: 6,
  });

  if (dishes.length < 2) {
    return {
      found: false,
      count: dishes.length,
      message:
        "Could not find at least two matching dishes in the catalogue to compare.",
      dishes: [],
    };
  }

  const profile = user
    ? { diet: user.diet, allergens: user.allergens, maxBudget: user.budget }
    : { diet: "nonveg" as const, allergens: [], maxBudget: null };

  const compared = dishes.map((d) => {
    const safety = evaluateDishGuardrails(d, profile);
    const transparency = buildDishTransparency(d, profile);
    return {
      id: d.id,
      name: d.name,
      restaurantName: d.restaurant.name,
      restaurantOpen: d.restaurant.isOpen,
      cuisine: d.restaurant.cuisine,
      price: d.price,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      recordedAllergens: transparency.recordedAllergens,
      ingredientInfoStatus: transparency.ingredientInfoStatus,
      safeForProfile: safety.safe && d.restaurant.isOpen,
      exclusionReasons: !d.restaurant.isOpen
        ? ["Restaurant currently closed", ...safety.reasons]
        : safety.reasons,
    };
  });

  return {
    found: true,
    dishes: compared,
  };
}
