import { prisma } from "../lib/prisma";
import { AppError, badRequest, forbidden, notFound } from "../lib/errors";

async function verifyDeliveredOrderOwnership(userId: string, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      groupOrder: {
        include: {
          participants: { select: { id: true, userId: true } },
          items: { select: { participantId: true, dishId: true } },
        },
      },
    },
  });

  if (!order) throw notFound("Order not found");

  const isOwner = order.userId === userId;
  const participant = order.groupOrder?.participants.find(
    (p) => p.userId === userId,
  );
  if (!isOwner && !participant) {
    throw forbidden("You can only review your own completed orders.");
  }

  if (order.status !== "DELIVERED") {
    throw new AppError(
      400,
      "ORDER_NOT_DELIVERED",
      "Only delivered orders can be reviewed.",
    );
  }

  return { order, isOwner, participant };
}

export async function submitRestaurantReview(
  userId: string,
  input: { orderId: string; rating: number; comment: string },
) {
  const { order } = await verifyDeliveredOrderOwnership(userId, input.orderId);

  const existing = await prisma.restaurantReview.findUnique({
    where: { userId_orderId: { userId, orderId: order.id } },
  });
  if (existing) {
    throw new AppError(
      409,
      "DUPLICATE_REVIEW",
      "You have already reviewed this restaurant for this order.",
    );
  }

  return prisma.restaurantReview.create({
    data: {
      userId,
      restaurantId: order.restaurantId,
      orderId: order.id,
      rating: input.rating,
      comment: input.comment.trim(),
    },
    include: {
      user: { select: { name: true } },
    },
  });
}

export async function updateRestaurantReview(
  userId: string,
  reviewId: string,
  input: { rating?: number; comment?: string },
) {
  const review = await prisma.restaurantReview.findUnique({
    where: { id: reviewId },
  });
  if (!review) throw notFound("Review not found");
  if (review.userId !== userId) {
    throw forbidden("You can only edit your own reviews.");
  }

  return prisma.restaurantReview.update({
    where: { id: review.id },
    data: {
      ...(input.rating !== undefined ? { rating: input.rating } : {}),
      ...(input.comment !== undefined ? { comment: input.comment.trim() } : {}),
    },
  });
}

export async function deleteRestaurantReview(userId: string, reviewId: string) {
  const review = await prisma.restaurantReview.findUnique({
    where: { id: reviewId },
  });
  if (!review) throw notFound("Review not found");
  if (review.userId !== userId) {
    throw forbidden("You can only delete your own reviews.");
  }
  await prisma.restaurantReview.delete({ where: { id: review.id } });
  return { ok: true };
}

export async function submitDishReview(
  userId: string,
  input: { orderId: string; dishId: string; rating: number; comment: string },
) {
  const { order, isOwner, participant } = await verifyDeliveredOrderOwnership(
    userId,
    input.orderId,
  );

  // For group participants (non-organizer), restrict dish reviews to their own contributed items
  if (order.groupOrder && !isOwner && participant) {
    const contributed = order.groupOrder.items.some(
      (gi) => gi.participantId === participant.id && gi.dishId === input.dishId,
    );
    if (!contributed) {
      throw forbidden(
        "You can only review dishes you ordered in this group order.",
      );
    }
  } else {
    const purchased = order.items.some((i) => i.dishId === input.dishId);
    if (!purchased) {
      throw badRequest("This dish was not part of the selected order.");
    }
  }

  const existing = await prisma.dishReview.findUnique({
    where: {
      userId_orderId_dishId: { userId, orderId: order.id, dishId: input.dishId },
    },
  });
  if (existing) {
    throw new AppError(
      409,
      "DUPLICATE_REVIEW",
      "You have already reviewed this dish for this order.",
    );
  }

  return prisma.dishReview.create({
    data: {
      userId,
      dishId: input.dishId,
      orderId: order.id,
      rating: input.rating,
      comment: input.comment.trim(),
    },
    include: {
      user: { select: { name: true } },
    },
  });
}

export async function getRestaurantReviews(restaurantId: string) {
  const [restaurant, reviews] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, name: true, rating: true },
    }),
    prisma.restaurantReview.findMany({
      where: { restaurantId },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { user: { select: { name: true } } },
    }),
  ]);

  if (!restaurant) throw notFound("Restaurant not found");

  const count = reviews.length;
  const verifiedAverage =
    count > 0
      ? Number(
          (reviews.reduce((s, r) => s + r.rating, 0) / count).toFixed(2),
        )
      : null;

  return {
    restaurantId: restaurant.id,
    catalogueRating: restaurant.rating,
    verifiedAverageRating: verifiedAverage,
    verifiedReviewCount: count,
    reviews: reviews.map((r) => ({
      id: r.id,
      userId: r.userId,
      authorName: r.user.name,
      orderId: r.orderId,
      rating: r.rating,
      comment: r.comment,
      verifiedPurchase: true,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function getDishReviews(dishId: string) {
  const [dish, reviews] = await Promise.all([
    prisma.dish.findUnique({
      where: { id: dishId },
      select: { id: true, name: true, rating: true },
    }),
    prisma.dishReview.findMany({
      where: { dishId },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { user: { select: { name: true } } },
    }),
  ]);

  if (!dish) throw notFound("Dish not found");

  const count = reviews.length;
  const verifiedAverage =
    count > 0
      ? Number(
          (reviews.reduce((s, r) => s + r.rating, 0) / count).toFixed(2),
        )
      : null;

  return {
    dishId: dish.id,
    catalogueRating: dish.rating,
    verifiedAverageRating: verifiedAverage,
    verifiedReviewCount: count,
    reviews: reviews.map((r) => ({
      id: r.id,
      userId: r.userId,
      authorName: r.user.name,
      orderId: r.orderId,
      rating: r.rating,
      comment: r.comment,
      verifiedPurchase: true,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
