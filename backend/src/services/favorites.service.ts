import { prisma } from "../lib/prisma";
import { AppError, badRequest, notFound } from "../lib/errors";
import type { AuthenticatedUser } from "../middleware/auth";
import { addToCart, calculateDeliveryFee } from "./cart.service";
import { evaluateDishGuardrails } from "./guardrails.service";
import { createNotificationIdempotent } from "./notifications.service";

export async function listUserFavoritesAndFollows(user: AuthenticatedUser) {
  const [favRestaurants, favDishes, follows] = await Promise.all([
    prisma.userFavoriteRestaurant.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { restaurant: true },
    }),
    prisma.userFavoriteDish.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        dish: {
          include: {
            restaurant: {
              select: { id: true, name: true, city: true, isOpen: true },
            },
          },
        },
      },
    }),
    prisma.restaurantFollow.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: { restaurant: true },
    }),
  ]);

  // Real closed -> open availability transition check (only when DB restaurant.isOpen actually changed)
  const alertsTriggered: Array<{ restaurantId: string; restaurantName: string }> = [];
  for (const f of follows) {
    if (!f.lastKnownOpen && f.restaurant.isOpen) {
      const updated = await prisma.restaurantFollow.updateMany({
        where: { id: f.id, lastKnownOpen: false },
        data: { lastKnownOpen: true },
      });
      if (updated.count === 1) {
        await createNotificationIdempotent({
          userId: user.id,
          type: "RESTAURANT_OPEN",
          title: `${f.restaurant.name} is now open!`,
          message: `${f.restaurant.name} (${f.restaurant.city}) is accepting orders again.`,
          restaurantId: f.restaurant.id,
          dedupeKey: `rest_open:${f.restaurant.id}:${f.updatedAt.toISOString()}`,
        });
        alertsTriggered.push({
          restaurantId: f.restaurant.id,
          restaurantName: f.restaurant.name,
        });
      }
    } else if (f.lastKnownOpen && !f.restaurant.isOpen) {
      await prisma.restaurantFollow.updateMany({
        where: { id: f.id, lastKnownOpen: true },
        data: { lastKnownOpen: false },
      });
    }
  }

  return {
    restaurants: favRestaurants.map((fr) => ({
      id: fr.restaurant.id,
      name: fr.restaurant.name,
      city: fr.restaurant.city,
      cuisine: fr.restaurant.cuisine,
      rating: fr.restaurant.rating,
      isOpen: fr.restaurant.isOpen,
      priceBand: fr.restaurant.priceBand,
      savedAt: fr.createdAt.toISOString(),
    })),
    dishes: favDishes.map((fd) => {
      const safety = evaluateDishGuardrails(fd.dish, {
        diet: user.diet,
        allergens: user.allergens,
        maxBudget: user.budget,
      });
      return {
        id: fd.dish.id,
        name: fd.dish.name,
        price: fd.dish.price,
        vegType: fd.dish.vegType,
        jainFriendly: fd.dish.jainFriendly,
        spiceLevel: fd.dish.spiceLevel,
        rating: fd.dish.rating,
        restaurant: fd.dish.restaurant,
        available: fd.dish.restaurant.isOpen,
        safety,
        savedAt: fd.createdAt.toISOString(),
      };
    }),
    followedRestaurants: follows.map((f) => ({
      id: f.restaurant.id,
      name: f.restaurant.name,
      city: f.restaurant.city,
      cuisine: f.restaurant.cuisine,
      isOpen: f.restaurant.isOpen,
      openHours: f.restaurant.openHours,
      followedAt: f.createdAt.toISOString(),
    })),
    alertsTriggered,
  };
}

export async function addFavoriteRestaurant(
  userId: string,
  restaurantId: string,
) {
  const rest = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { id: true },
  });
  if (!rest) throw notFound("Restaurant not found");

  await prisma.userFavoriteRestaurant.upsert({
    where: { userId_restaurantId: { userId, restaurantId } },
    create: { userId, restaurantId },
    update: {},
  });
  return { ok: true };
}

export async function removeFavoriteRestaurant(
  userId: string,
  restaurantId: string,
) {
  await prisma.userFavoriteRestaurant.deleteMany({
    where: { userId, restaurantId },
  });
  return { ok: true };
}

export async function addFavoriteDish(userId: string, dishId: string) {
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    select: { id: true },
  });
  if (!dish) throw notFound("Dish not found");

  await prisma.userFavoriteDish.upsert({
    where: { userId_dishId: { userId, dishId } },
    create: { userId, dishId },
    update: {},
  });
  return { ok: true };
}

export async function removeFavoriteDish(userId: string, dishId: string) {
  await prisma.userFavoriteDish.deleteMany({
    where: { userId, dishId },
  });
  return { ok: true };
}

export async function followRestaurant(userId: string, restaurantId: string) {
  const rest = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { id: true, isOpen: true },
  });
  if (!rest) throw notFound("Restaurant not found");

  await prisma.restaurantFollow.upsert({
    where: { userId_restaurantId: { userId, restaurantId } },
    create: { userId, restaurantId, lastKnownOpen: rest.isOpen },
    update: { lastKnownOpen: rest.isOpen },
  });
  return { ok: true, isOpen: rest.isOpen };
}

export async function unfollowRestaurant(userId: string, restaurantId: string) {
  await prisma.restaurantFollow.deleteMany({
    where: { userId, restaurantId },
  });
  return { ok: true };
}

export async function validateReorder(
  user: AuthenticatedUser,
  orderId: string,
) {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      OR: [
        { userId: user.id },
        { groupOrder: { participants: { some: { userId: user.id } } } },
      ],
    },
    include: {
      restaurant: true,
      items: true,
    },
  });

  if (!order) throw notFound("Order not found");

  const dishIds = order.items.map((i) => i.dishId);
  const currentDishes = await prisma.dish.findMany({
    where: { id: { in: dishIds } },
  });
  const dishMap = new Map(currentDishes.map((d) => [d.id, d]));

  const eligibleItems: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    historicalUnitPrice: number;
    currentUnitPrice: number;
    currentLineTotal: number;
    priceChanged: boolean;
  }> = [];

  const excludedItems: Array<{
    dishId: string;
    dishName: string;
    reason: string;
  }> = [];

  if (!order.restaurant.isOpen) {
    for (const item of order.items) {
      excludedItems.push({
        dishId: item.dishId,
        dishName: item.dishName,
        reason: `${order.restaurant.name} is currently closed`,
      });
    }
    return {
      orderId: order.id,
      restaurant: {
        id: order.restaurant.id,
        name: order.restaurant.name,
        isOpen: order.restaurant.isOpen,
      },
      canReorder: false,
      eligibleItems,
      excludedItems,
      currentSubtotal: 0,
      currentDeliveryFee: 0,
      currentTotal: 0,
    };
  }

  for (const item of order.items) {
    const current = dishMap.get(item.dishId);
    if (!current) {
      excludedItems.push({
        dishId: item.dishId,
        dishName: item.dishName,
        reason: "Dish is no longer on the menu",
      });
      continue;
    }

    const safety = evaluateDishGuardrails(current, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      excludedItems.push({
        dishId: item.dishId,
        dishName: current.name,
        reason: safety.reasons.join(", "),
      });
      continue;
    }

    eligibleItems.push({
      dishId: current.id,
      dishName: current.name,
      quantity: item.quantity,
      historicalUnitPrice: item.unitPrice,
      currentUnitPrice: current.price,
      currentLineTotal: current.price * item.quantity,
      priceChanged: current.price !== item.unitPrice,
    });
  }

  const currentSubtotal = eligibleItems.reduce(
    (s, i) => s + i.currentLineTotal,
    0,
  );
  const currentDeliveryFee = calculateDeliveryFee(currentSubtotal);
  const currentTotal = currentSubtotal + currentDeliveryFee;

  return {
    orderId: order.id,
    restaurant: {
      id: order.restaurant.id,
      name: order.restaurant.name,
      isOpen: order.restaurant.isOpen,
    },
    canReorder: eligibleItems.length > 0,
    eligibleItems,
    excludedItems,
    currentSubtotal,
    currentDeliveryFee,
    currentTotal,
  };
}

export async function executeReorder(
  user: AuthenticatedUser,
  orderId: string,
  replaceCart = false,
) {
  const plan = await validateReorder(user, orderId);
  if (!plan.restaurant.isOpen) {
    throw new AppError(
      400,
      "RESTAURANT_CLOSED",
      `${plan.restaurant.name} is currently closed and cannot accept reorders.`,
    );
  }
  if (plan.eligibleItems.length === 0) {
    throw badRequest("No eligible items from this order can be reordered.");
  }

  let latestCart = null;
  for (const [i, item] of plan.eligibleItems.entries()) {
    latestCart = await addToCart(user, {
      dishId: item.dishId,
      quantity: item.quantity,
      replaceCart: i === 0 ? replaceCart : false,
    });
  }

  return {
    cart: latestCart,
    reorderedCount: plan.eligibleItems.length,
    excludedItems: plan.excludedItems,
  };
}
