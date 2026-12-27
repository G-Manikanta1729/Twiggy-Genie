import { prisma } from "../lib/prisma";
import { notFound } from "../lib/errors";
import type { AuthenticatedUser } from "../middleware/auth";

export async function getLearnedFoodPreferences(user: AuthenticatedUser) {
  const [feedbackRows, favRestaurants, favDishes, deliveredOrders] =
    await Promise.all([
      prisma.userPreferenceFeedback.findMany({
        where: { userId: user.id },
        include: {
          dish: {
            include: {
              restaurant: { select: { id: true, name: true, cuisine: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.userFavoriteRestaurant.findMany({
        where: { userId: user.id },
        include: { restaurant: { select: { id: true, name: true, cuisine: true } } },
      }),
      prisma.userFavoriteDish.findMany({
        where: { userId: user.id },
        include: { dish: { select: { id: true, name: true, spiceLevel: true } } },
      }),
      prisma.order.findMany({
        where: { userId: user.id, status: "DELIVERED" },
        orderBy: { deliveredAt: "desc" },
        take: 25,
        include: {
          restaurant: { select: { id: true, name: true, cuisine: true } },
          items: true,
        },
      }),
    ]);

  const dishOrderCounts = new Map<string, { dishName: string; count: number }>();
  const cuisineCounts = new Map<string, number>();

  for (const fr of favRestaurants) {
    cuisineCounts.set(
      fr.restaurant.cuisine,
      (cuisineCounts.get(fr.restaurant.cuisine) ?? 0) + 2,
    );
  }

  for (const order of deliveredOrders) {
    cuisineCounts.set(
      order.restaurant.cuisine,
      (cuisineCounts.get(order.restaurant.cuisine) ?? 0) + 1,
    );
    for (const item of order.items) {
      const prev = dishOrderCounts.get(item.dishId);
      if (prev) {
        prev.count += item.quantity;
      } else {
        dishOrderCounts.set(item.dishId, {
          dishName: item.dishName,
          count: item.quantity,
        });
      }
    }
  }

  // Only treat repeatedly ordered dishes (>= 2) as a learned pattern
  const repeatedDishes = Array.from(dishOrderCounts.entries())
    .filter(([, v]) => v.count >= 2)
    .map(([dishId, v]) => ({ dishId, dishName: v.dishName, orderCount: v.count }))
    .sort((a, b) => b.orderCount - a.orderCount);

  const likedDishes = feedbackRows
    .filter((f) => f.liked)
    .map((f) => ({
      dishId: f.dish.id,
      dishName: f.dish.name,
      restaurantName: f.dish.restaurant.name,
      cuisine: f.dish.restaurant.cuisine,
      spiceLevel: f.dish.spiceLevel,
    }));

  const dislikedDishes = feedbackRows
    .filter((f) => !f.liked)
    .map((f) => ({
      dishId: f.dish.id,
      dishName: f.dish.name,
      restaurantName: f.dish.restaurant.name,
    }));

  const spiceSamples = [
    ...feedbackRows.filter((f) => f.liked).map((f) => f.dish.spiceLevel),
    ...favDishes.map((f) => f.dish.spiceLevel),
  ];
  const inferredSpicePreference =
    spiceSamples.length > 0
      ? Number(
          (
            spiceSamples.reduce((a, b) => a + b, 0) / spiceSamples.length
          ).toFixed(1),
        )
      : null;

  const inferredFavoriteCuisines = Array.from(cuisineCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([cuisine, score]) => ({ cuisine, score }));

  return {
    explicitGuardrails: {
      diet: user.diet,
      allergens: user.allergens,
      budget: user.budget,
      note: "Explicit profile guardrails are never overridden by learned preferences.",
    },
    likedDishes,
    dislikedDishes,
    repeatedDishes,
    inferredFavoriteCuisines,
    inferredSpicePreference,
  };
}

export async function recordDishFeedback(
  userId: string,
  dishId: string,
  liked: boolean,
) {
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    select: { id: true },
  });
  if (!dish) throw notFound("Dish not found");

  await prisma.userPreferenceFeedback.upsert({
    where: { userId_dishId: { userId, dishId } },
    create: { userId, dishId, liked },
    update: { liked },
  });

  return { ok: true, dishId, liked };
}

export async function resetLearnedPreferences(userId: string) {
  await prisma.userPreferenceFeedback.deleteMany({ where: { userId } });
  return { ok: true };
}
