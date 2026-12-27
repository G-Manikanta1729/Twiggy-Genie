import { prisma } from "../lib/prisma";
import type { AuthenticatedUser } from "../middleware/auth";

export interface AchievementDefinition {
  key: "explorer" | "spice_explorer" | "cuisine_collector" | "variety_champion";
  title: string;
  description: string;
  target: number;
}

export const ACHIEVEMENT_DEFINITIONS: AchievementDefinition[] = [
  {
    key: "explorer",
    title: "Explorer",
    description: "Try 5 different restaurants from completed orders",
    target: 5,
  },
  {
    key: "spice_explorer",
    title: "Spice Explorer",
    description: "Try 5 different spicy dishes (spice level 3+)",
    target: 5,
  },
  {
    key: "cuisine_collector",
    title: "Cuisine Collector",
    description: "Discover 5 different cuisines",
    target: 5,
  },
  {
    key: "variety_champion",
    title: "Variety Champion",
    description: "Try 10 different dishes",
    target: 10,
  },
];

export async function getFoodPassport(user: AuthenticatedUser) {
  // Only count verified DELIVERED orders (never cancelled, failed, or unplaced carts)
  const deliveredOrders = await prisma.order.findMany({
    where: {
      status: "DELIVERED",
      OR: [
        { userId: user.id },
        {
          groupOrder: {
            participants: {
              some: { userId: user.id },
            },
          },
        },
      ],
    },
    orderBy: { deliveredAt: "desc" },
    include: {
      restaurant: {
        select: { id: true, name: true, cuisine: true, city: true, rating: true },
      },
      items: true,
      groupOrder: {
        include: {
          participants: {
            select: { id: true, userId: true },
          },
          items: {
            include: {
              dish: { select: { id: true, name: true, price: true } },
            },
          },
        },
      },
    },
  });

  // Collect all dish IDs to look up verified spice levels from Dish table
  const allDishIds = new Set<string>();
  const orderContribItems = new Map<
    string,
    Array<{ dishId: string; dishName: string; quantity: number; lineTotal: number }>
  >();

  for (const order of deliveredOrders) {
    let relevantItems: Array<{
      dishId: string;
      dishName: string;
      quantity: number;
      lineTotal: number;
    }>;

    if (order.groupOrder && order.userId !== user.id) {
      const participant = order.groupOrder.participants.find(
        (p) => p.userId === user.id,
      );
      relevantItems = participant
        ? order.groupOrder.items
            .filter((gi) => gi.participantId === participant.id)
            .map((gi) => ({
              dishId: gi.dish.id,
              dishName: gi.dish.name,
              quantity: gi.quantity,
              lineTotal: gi.dish.price * gi.quantity,
            }))
        : [];
    } else {
      relevantItems = order.items.map((i) => ({
        dishId: i.dishId,
        dishName: i.dishName,
        quantity: i.quantity,
        lineTotal: i.lineTotal,
      }));
    }

    orderContribItems.set(order.id, relevantItems);
    for (const item of relevantItems) {
      allDishIds.add(item.dishId);
    }
  }

  const dishRows =
    allDishIds.size > 0
      ? await prisma.dish.findMany({
          where: { id: { in: Array.from(allDishIds) } },
          select: { id: true, spiceLevel: true, vegType: true },
        })
      : [];
  const dishMetaMap = new Map(dishRows.map((d) => [d.id, d]));

  const restaurantMap = new Map<
    string,
    {
      restaurantId: string;
      name: string;
      cuisine: string;
      city: string;
      rating: number;
      orderCount: number;
      lastVisitedAt: string;
    }
  >();
  const cuisineMap = new Map<string, number>();
  const dishFreqMap = new Map<
    string,
    { dishId: string; dishName: string; totalQuantity: number; orderCount: number; spiceLevel: number | null }
  >();
  const spicyDishIds = new Set<string>();

  for (const order of deliveredOrders) {
    const items = orderContribItems.get(order.id) ?? [];
    if (items.length === 0) continue;

    const existingRest = restaurantMap.get(order.restaurant.id);
    const visitedAt = (order.deliveredAt ?? order.placedAt).toISOString();
    if (existingRest) {
      existingRest.orderCount += 1;
    } else {
      restaurantMap.set(order.restaurant.id, {
        restaurantId: order.restaurant.id,
        name: order.restaurant.name,
        cuisine: order.restaurant.cuisine,
        city: order.restaurant.city,
        rating: order.restaurant.rating,
        orderCount: 1,
        lastVisitedAt: visitedAt,
      });
    }

    cuisineMap.set(
      order.restaurant.cuisine,
      (cuisineMap.get(order.restaurant.cuisine) ?? 0) + 1,
    );

    for (const item of items) {
      const meta = dishMetaMap.get(item.dishId);
      const spice = meta?.spiceLevel ?? null;
      if (spice !== null && spice >= 3) {
        spicyDishIds.add(item.dishId);
      }
      const existingDish = dishFreqMap.get(item.dishId);
      if (existingDish) {
        existingDish.totalQuantity += item.quantity;
        existingDish.orderCount += 1;
      } else {
        dishFreqMap.set(item.dishId, {
          dishId: item.dishId,
          dishName: item.dishName,
          totalQuantity: item.quantity,
          orderCount: 1,
          spiceLevel: spice,
        });
      }
    }
  }

  const restaurantsVisitedCount = restaurantMap.size;
  const cuisinesExploredCount = cuisineMap.size;
  const dishesTriedCount = dishFreqMap.size;
  const spicyDishesCount = spicyDishIds.size;

  const progressMap: Record<AchievementDefinition["key"], number> = {
    explorer: restaurantsVisitedCount,
    spice_explorer: spicyDishesCount,
    cuisine_collector: cuisinesExploredCount,
    variety_champion: dishesTriedCount,
  };

  // Persist newly unlocked achievements atomically & idempotently
  const newlyUnlocked = ACHIEVEMENT_DEFINITIONS.filter(
    (def) => progressMap[def.key] >= def.target,
  ).map((def) => ({
    userId: user.id,
    achievementKey: def.key,
  }));

  if (newlyUnlocked.length > 0) {
    await prisma.userAchievement.createMany({
      data: newlyUnlocked,
      skipDuplicates: true,
    });
  }

  const savedAchievements = await prisma.userAchievement.findMany({
    where: { userId: user.id },
  });
  const earnedMap = new Map(
    savedAchievements.map((a) => [a.achievementKey, a.unlockedAt.toISOString()]),
  );

  const achievements = ACHIEVEMENT_DEFINITIONS.map((def) => {
    const current = progressMap[def.key];
    const earnedAt = earnedMap.get(def.key) ?? null;
    return {
      key: def.key,
      title: def.title,
      description: def.description,
      current,
      target: def.target,
      progressPct: Math.min(100, Math.round((current / def.target) * 100)),
      unlocked: earnedAt !== null,
      earnedAt,
    };
  });

  // Real discovery suggestions from unexplored open restaurants in user's city
  const visitedRestIds = Array.from(restaurantMap.keys());
  const visitedCuisines = new Set(cuisineMap.keys());
  const unexploredRestaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: user.city, mode: "insensitive" },
      isOpen: true,
      ...(visitedRestIds.length > 0 ? { id: { notIn: visitedRestIds } } : {}),
    },
    orderBy: { rating: "desc" },
    take: 6,
    select: { id: true, name: true, cuisine: true, city: true, rating: true },
  });

  const unexploredCuisines = Array.from(
    new Set(
      unexploredRestaurants
        .map((r) => r.cuisine)
        .filter((c) => !visitedCuisines.has(c)),
    ),
  ).slice(0, 4);

  const mostOrderedDishes = Array.from(dishFreqMap.values())
    .sort((a, b) => b.totalQuantity - a.totalQuantity)
    .slice(0, 5);

  const recentActivity = deliveredOrders
    .filter((o) => (orderContribItems.get(o.id)?.length ?? 0) > 0)
    .slice(0, 8)
    .map((o) => {
      const items = orderContribItems.get(o.id) ?? [];
      return {
        orderId: o.id,
        restaurantId: o.restaurant.id,
        restaurantName: o.restaurant.name,
        cuisine: o.restaurant.cuisine,
        deliveredAt: (o.deliveredAt ?? o.placedAt).toISOString(),
        itemCount: items.reduce((s, i) => s + i.quantity, 0),
        totalAmount: o.userId === user.id
          ? o.totalAmount
          : items.reduce((s, i) => s + i.lineTotal, 0),
      };
    });

  return {
    stats: {
      completedOrdersCount: deliveredOrders.length,
      restaurantsVisitedCount,
      cuisinesExploredCount,
      dishesTriedCount,
      spicyDishesCount,
    },
    restaurantsVisited: Array.from(restaurantMap.values()),
    cuisinesExplored: Array.from(cuisineMap.entries())
      .map(([cuisine, orderCount]) => ({ cuisine, orderCount }))
      .sort((a, b) => b.orderCount - a.orderCount),
    mostOrderedDishes,
    recentActivity,
    achievements,
    discoverySuggestions: {
      newCuisines: unexploredCuisines,
      newRestaurants: unexploredRestaurants.slice(0, 3),
    },
  };
}
