import type { DietType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { badRequest, notFound } from "../lib/errors";
import type { AuthenticatedUser } from "../middleware/auth";
import { validateReorder } from "./favorites.service";
import {
  buildDishTransparency,
  evaluateDishGuardrails,
} from "./guardrails.service";

export async function smartReorderAssistant(
  user: AuthenticatedUser,
  input: { orderId?: string },
) {
  const targetOrder = input.orderId
    ? await prisma.order.findFirst({
        where: { id: input.orderId, userId: user.id },
        orderBy: { placedAt: "desc" },
      })
    : await prisma.order.findFirst({
        where: { userId: user.id, status: "DELIVERED" },
        orderBy: { deliveredAt: "desc" },
      }) ??
      (await prisma.order.findFirst({
        where: { userId: user.id, status: { not: "CANCELLED" } },
        orderBy: { placedAt: "desc" },
      }));

  if (!targetOrder) {
    return {
      found: false,
      message: "You have no previous eligible orders to reorder yet.",
    };
  }

  const plan = await validateReorder(user, targetOrder.id);
  return {
    found: true,
    plan,
    note: "Review eligible items and current prices above. Ask me to add them to your cart or preview your order before placing.",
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
