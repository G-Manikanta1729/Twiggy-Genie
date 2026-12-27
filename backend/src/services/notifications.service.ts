import type { OrderStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notFound } from "../lib/errors";

const STATUS_LABELS: Record<OrderStatus, { title: string; verb: string }> = {
  PLACED: { title: "Order Placed", verb: "has been placed" },
  ACCEPTED: { title: "Order Accepted", verb: "was accepted by the kitchen" },
  PREPARING: { title: "Order Preparing", verb: "is now being prepared" },
  OUT_FOR_DELIVERY: {
    title: "Out for Delivery",
    verb: "is out for delivery",
  },
  DELIVERED: { title: "Order Delivered", verb: "has been delivered" },
  CANCELLED: { title: "Order Cancelled", verb: "was cancelled" },
};

export async function createNotificationIdempotent(input: {
  userId: string;
  type: string;
  title: string;
  message: string;
  dedupeKey: string;
  orderId?: string;
  restaurantId?: string;
}): Promise<void> {
  await prisma.notification.createMany({
    data: [
      {
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        dedupeKey: input.dedupeKey,
        orderId: input.orderId ?? null,
        restaurantId: input.restaurantId ?? null,
      },
    ],
    skipDuplicates: true,
  });
}

export async function notifyOrderLifecycleTransition(
  orderId: string,
  status: OrderStatus,
): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      userId: true,
      restaurantId: true,
      restaurantName: true,
      groupOrder: {
        select: {
          participants: {
            where: { userId: { not: null } },
            select: { userId: true },
          },
        },
      },
    },
  });
  if (!order) return;

  const recipientIds = new Set<string>([order.userId]);
  if (order.groupOrder) {
    for (const p of order.groupOrder.participants) {
      if (p.userId) recipientIds.add(p.userId);
    }
  }

  const meta = STATUS_LABELS[status];
  const dedupeKey = `order:${order.id}:${status}`;
  const message = `Your order at ${order.restaurantName} ${meta.verb}.`;

  await prisma.notification.createMany({
    data: Array.from(recipientIds).map((uid) => ({
      userId: uid,
      type: `ORDER_${status}`,
      title: meta.title,
      message,
      orderId: order.id,
      restaurantId: order.restaurantId,
      dedupeKey,
    })),
    skipDuplicates: true,
  });
}

export async function listUserNotifications(userId: string, limit = 30) {
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: Math.min(100, Math.max(1, limit)),
    }),
    prisma.notification.count({
      where: { userId, isRead: false },
    }),
  ]);

  return { notifications, unreadCount };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
) {
  const updated = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { isRead: true },
  });
  if (updated.count === 0) {
    throw notFound("Notification not found");
  }
  return { ok: true };
}

export async function markAllNotificationsRead(userId: string) {
  await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
  return { ok: true };
}
