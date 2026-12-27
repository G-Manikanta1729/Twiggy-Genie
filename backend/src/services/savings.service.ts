import { prisma } from "../lib/prisma";

export async function getDiningSavingsSummary(userId: string) {
  const deliveredOrders = await prisma.order.findMany({
    where: {
      status: "DELIVERED",
      OR: [
        { userId },
        {
          groupOrder: {
            participants: { some: { userId } },
          },
        },
      ],
    },
    orderBy: { deliveredAt: "desc" },
    include: {
      restaurant: { select: { id: true, name: true, cuisine: true } },
      groupOrder: {
        include: {
          participants: { select: { id: true, userId: true } },
          items: {
            include: {
              dish: { select: { price: true } },
            },
          },
        },
      },
    },
  });

  let totalSpent = 0;
  const byRestaurantMap = new Map<
    string,
    { restaurantId: string; restaurantName: string; cuisine: string; totalSpent: number; orderCount: number }
  >();
  const byMonthMap = new Map<string, { month: string; totalSpent: number; orderCount: number }>();
  const byCuisineMap = new Map<string, { cuisine: string; totalSpent: number; orderCount: number }>();

  for (const order of deliveredOrders) {
    let amountPaid = order.totalAmount;
    if (order.groupOrder && order.userId !== userId) {
      const participant = order.groupOrder.participants.find(
        (p) => p.userId === userId,
      );
      amountPaid = participant
        ? order.groupOrder.items
            .filter((gi) => gi.participantId === participant.id)
            .reduce((s, gi) => s + gi.dish.price * gi.quantity, 0)
        : 0;
      if (amountPaid === 0) continue;
    }

    totalSpent += amountPaid;

    const restEntry = byRestaurantMap.get(order.restaurant.id);
    if (restEntry) {
      restEntry.totalSpent += amountPaid;
      restEntry.orderCount += 1;
    } else {
      byRestaurantMap.set(order.restaurant.id, {
        restaurantId: order.restaurant.id,
        restaurantName: order.restaurant.name,
        cuisine: order.restaurant.cuisine,
        totalSpent: amountPaid,
        orderCount: 1,
      });
    }

    const dt = order.deliveredAt ?? order.placedAt;
    const monthKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
    const monthEntry = byMonthMap.get(monthKey);
    if (monthEntry) {
      monthEntry.totalSpent += amountPaid;
      monthEntry.orderCount += 1;
    } else {
      byMonthMap.set(monthKey, {
        month: monthKey,
        totalSpent: amountPaid,
        orderCount: 1,
      });
    }

    const cuisineEntry = byCuisineMap.get(order.restaurant.cuisine);
    if (cuisineEntry) {
      cuisineEntry.totalSpent += amountPaid;
      cuisineEntry.orderCount += 1;
    } else {
      byCuisineMap.set(order.restaurant.cuisine, {
        cuisine: order.restaurant.cuisine,
        totalSpent: amountPaid,
        orderCount: 1,
      });
    }
  }

  const completedOrdersCount = deliveredOrders.length;
  const averageOrderValue =
    completedOrdersCount > 0 ? Math.round(totalSpent / completedOrdersCount) : 0;

  return {
    totalSpent,
    completedOrdersCount,
    averageOrderValue,
    verifiedDiscountSavings: 0,
    originalEligibleTotal: totalSpent,
    savingsNote:
      "No verified promotional discounts or coupons are recorded on completed orders; verified offer savings are ₹0.",
    spendingByRestaurant: Array.from(byRestaurantMap.values()).sort(
      (a, b) => b.totalSpent - a.totalSpent,
    ),
    spendingByMonth: Array.from(byMonthMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month),
    ),
    spendingByCuisine: Array.from(byCuisineMap.values()).sort(
      (a, b) => b.totalSpent - a.totalSpent,
    ),
  };
}
