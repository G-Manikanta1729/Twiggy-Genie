import type { OrderStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError, badRequest, notFound } from "../lib/errors";
import { calculateDeliveryEta } from "../lib/geo";
import type { AuthenticatedUser } from "../middleware/auth";
import type { CancelOrderInput, PlaceOrderInput } from "../schemas/cart.schema";
import { calculateDeliveryFee, computeCartHash } from "./cart.service";
import { evaluateDishGuardrails } from "./guardrails.service";
import { notifyOrderLifecycleTransition } from "./notifications.service";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const HIGH_VALUE_THRESHOLD = 2000;

const CANCELLABLE_STATUSES = new Set<OrderStatus>(["PLACED", "ACCEPTED"]);

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
};

export function scheduleOrderLifecycleSimulation(orderId: string): void {
  const steps: Array<{ delayMs: number; from: OrderStatus; to: OrderStatus }> = [
    { delayMs: 5000, from: "PLACED", to: "ACCEPTED" },
    { delayMs: 12000, from: "ACCEPTED", to: "PREPARING" },
    { delayMs: 20000, from: "PREPARING", to: "OUT_FOR_DELIVERY" },
    { delayMs: 30000, from: "OUT_FOR_DELIVERY", to: "DELIVERED" },
  ];

  for (const step of steps) {
    const timer = setTimeout(async () => {
      try {
        const now = new Date();
        const timestampField =
          step.to === "ACCEPTED"
            ? { acceptedAt: now }
            : step.to === "PREPARING"
              ? { preparingAt: now }
              : step.to === "OUT_FOR_DELIVERY"
                ? { outForDeliveryAt: now }
                : { deliveredAt: now };

        const updated = await prisma.order.updateMany({
          where: { id: orderId, status: step.from },
          data: { status: step.to, ...timestampField },
        });
        if (updated.count > 0) {
          await notifyOrderLifecycleTransition(orderId, step.to);
        }
      } catch {
        // Background simulator ignores transient errors after shutdown
      }
    }, step.delayMs);

    // Do not keep Node process / test runner alive for background simulation timers
    timer.unref();
  }
}

export async function previewOrder(user: AuthenticatedUser) {
  const [cart, defaultAddress] = await Promise.all([
    prisma.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: {
          orderBy: { createdAt: "asc" },
          include: { dish: true },
        },
      },
    }),
    prisma.address.findFirst({
      where: { userId: user.id },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    }),
  ]);

  if (!cart || !cart.restaurant || cart.items.length === 0) {
    throw badRequest("Your cart is empty. Add items before previewing an order.");
  }

  if (!cart.restaurant.isOpen) {
    throw new AppError(
      400,
      "RESTAURANT_CLOSED",
      `${cart.restaurant.name} is currently closed and cannot accept orders.`,
    );
  }

  const violations: string[] = [];
  let subtotal = 0;
  let maxPrep = 10;

  const lineItems = cart.items.map((ci) => {
    const safety = evaluateDishGuardrails(ci.dish, {
      diet: user.diet,
      allergens: user.allergens,
    });
    if (!safety.safe) {
      violations.push(`${ci.dish.name}: ${safety.reasons.join(", ")}`);
    }

    const lineTotal = ci.dish.price * ci.quantity;
    subtotal += lineTotal;
    if (ci.dish.prepMinutes > maxPrep) {
      maxPrep = ci.dish.prepMinutes;
    }

    return {
      dishId: ci.dish.id,
      dishName: ci.dish.name,
      unitPrice: ci.dish.price,
      quantity: ci.quantity,
      lineTotal,
    };
  });

  if (violations.length > 0) {
    throw new AppError(
      400,
      "GUARDRAIL_VIOLATION",
      `Order blocked by dietary/allergen safety rules: ${violations.join(" | ")}`,
      { violations },
    );
  }

  const deliveryFee = calculateDeliveryFee(subtotal);
  const totalAmount = subtotal + deliveryFee;

  if (totalAmount > user.budget) {
    throw new AppError(
      400,
      "BUDGET_EXCEEDED",
      `Order total ₹${totalAmount} exceeds your configured budget of ₹${user.budget}.`,
      { totalAmount, budget: user.budget },
    );
  }

  const eta = calculateDeliveryEta({
    prepMinutes: maxPrep,
    restaurantLat: cart.restaurant.lat,
    restaurantLng: cart.restaurant.lng,
    userLat: defaultAddress?.lat ?? null,
    userLng: defaultAddress?.lng ?? null,
  });

  const cartHash = computeCartHash({
    restaurantId: cart.restaurant.id,
    items: lineItems.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
    deliveryFee,
    totalAmount,
  });

  const requiresHighValueApproval = totalAmount > HIGH_VALUE_THRESHOLD;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  const confirmation = await prisma.orderConfirmation.create({
    data: {
      userId: user.id,
      restaurantId: cart.restaurant.id,
      cartHash,
      subtotal,
      deliveryFee,
      totalAmount,
      etaMinutes: eta.etaMinutes,
      requiresHighValueApproval,
      expiresAt,
    },
  });

  return {
    confirmationId: confirmation.id,
    expiresAt: confirmation.expiresAt,
    requiresHighValueApproval,
    restaurant: {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
    },
    items: lineItems,
    subtotal,
    deliveryFee,
    totalAmount,
    eta,
    deliveryAddress: defaultAddress
      ? `${defaultAddress.label}: ${defaultAddress.line1}${defaultAddress.area ? `, ${defaultAddress.area}` : ""}, ${defaultAddress.city}`
      : null,
  };
}

export async function placeOrder(
  user: AuthenticatedUser,
  input: PlaceOrderInput,
) {
  const order = await prisma.$transaction(async (tx) => {
    const confirmation = await tx.orderConfirmation.findUnique({
      where: { id: input.confirmationId },
    });

    if (!confirmation || confirmation.userId !== user.id) {
      throw notFound("Order confirmation not found");
    }

    if (confirmation.usedAt !== null) {
      throw new AppError(
        409,
        "CONFIRMATION_ALREADY_USED",
        "This order confirmation has already been used. Please preview your order again.",
      );
    }

    if (confirmation.expiresAt <= new Date()) {
      throw new AppError(
        400,
        "CONFIRMATION_EXPIRED",
        "This order confirmation has expired. Please preview your order again.",
      );
    }

    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: {
        restaurant: true,
        items: {
          orderBy: { createdAt: "asc" },
          include: { dish: true },
        },
      },
    });

    if (!cart || !cart.restaurant || cart.items.length === 0) {
      throw badRequest("Your cart is empty");
    }

    if (!cart.restaurant.isOpen) {
      throw new AppError(
        400,
        "RESTAURANT_CLOSED",
        `${cart.restaurant.name} is currently closed and cannot accept orders.`,
      );
    }

    let subtotal = 0;
    const itemSnapshots = cart.items.map((ci) => {
      const safety = evaluateDishGuardrails(ci.dish, {
        diet: user.diet,
        allergens: user.allergens,
      });
      if (!safety.safe) {
        throw new AppError(
          400,
          "GUARDRAIL_VIOLATION",
          `Cannot place order: ${ci.dish.name} violates your safety profile (${safety.reasons.join(", ")}).`,
        );
      }

      const lineTotal = ci.dish.price * ci.quantity;
      subtotal += lineTotal;
      return {
        dishId: ci.dish.id,
        dishName: ci.dish.name,
        unitPrice: ci.dish.price,
        quantity: ci.quantity,
        lineTotal,
      };
    });

    const deliveryFee = calculateDeliveryFee(subtotal);
    const totalAmount = subtotal + deliveryFee;

    if (totalAmount > user.budget) {
      throw new AppError(
        400,
        "BUDGET_EXCEEDED",
        `Order total ₹${totalAmount} exceeds your budget of ₹${user.budget}.`,
      );
    }

    const liveHash = computeCartHash({
      restaurantId: cart.restaurant.id,
      items: itemSnapshots.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
      deliveryFee,
      totalAmount,
    });

    if (liveHash !== confirmation.cartHash) {
      throw new AppError(
        409,
        "CART_MODIFIED",
        "Your cart or item prices changed after preview. Please preview your order again.",
      );
    }

    if (confirmation.requiresHighValueApproval && input.confirmHighValue !== true) {
      throw new AppError(
        400,
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total ₹${totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit high-value confirmation is required.`,
      );
    }

    let deliveryAddressText: string | null = null;
    if (input.addressId) {
      const addr = await tx.address.findFirst({
        where: { id: input.addressId, userId: user.id },
      });
      if (!addr) {
        throw notFound("Selected delivery address not found");
      }
      deliveryAddressText = `${addr.label}: ${addr.line1}${addr.area ? `, ${addr.area}` : ""}, ${addr.city}`;
    } else {
      const defaultAddr = await tx.address.findFirst({
        where: { userId: user.id },
        orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      });
      if (defaultAddr) {
        deliveryAddressText = `${defaultAddr.label}: ${defaultAddr.line1}${defaultAddr.area ? `, ${defaultAddr.area}` : ""}, ${defaultAddr.city}`;
      }
    }

    // Atomic single-use confirmation consumption
    const claim = await tx.orderConfirmation.updateMany({
      where: { id: confirmation.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (claim.count !== 1) {
      throw new AppError(
        409,
        "CONFIRMATION_ALREADY_USED",
        "This order confirmation has already been consumed.",
      );
    }

    const createdOrder = await tx.order.create({
      data: {
        userId: user.id,
        restaurantId: cart.restaurant.id,
        restaurantName: cart.restaurant.name,
        status: "PLACED",
        subtotal,
        deliveryFee,
        totalAmount,
        etaMinutes: confirmation.etaMinutes,
        deliveryAddress: deliveryAddressText,
        confirmationId: confirmation.id,
        items: {
          create: itemSnapshots,
        },
      },
      include: { items: true },
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: null },
    });

    return createdOrder;
  });

  await notifyOrderLifecycleTransition(order.id, "PLACED").catch(() => {});
  scheduleOrderLifecycleSimulation(order.id);

  return order;
}

function formatOrderForUser(
  order: {
    id: string;
    userId: string;
    restaurantId: string;
    restaurantName: string;
    status: OrderStatus;
    subtotal: number;
    deliveryFee: number;
    totalAmount: number;
    etaMinutes: number;
    deliveryAddress: string | null;
    confirmationId: string;
    placedAt: Date;
    acceptedAt: Date | null;
    preparingAt: Date | null;
    outForDeliveryAt: Date | null;
    deliveredAt: Date | null;
    cancelledAt: Date | null;
    cancellationReason: string | null;
    items: Array<{
      id: string;
      orderId: string;
      dishId: string;
      dishName: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }>;
    groupOrder?: {
      shareCode: string;
      participants: Array<{
        id: string;
        userId: string | null;
        displayName: string;
        isOrganizer: boolean;
      }>;
      items: Array<{
        id: string;
        participantId: string;
        quantity: number;
        dish: { id: string; name: string; price: number };
      }>;
    } | null;
  },
  viewerUserId: string,
) {
  const { groupOrder, ...baseOrder } = order;
  if (!groupOrder) {
    return { ...baseOrder, groupInfo: null };
  }

  const isOrganizer = baseOrder.userId === viewerUserId;
  const myParticipant = groupOrder.participants.find(
    (p) => p.userId === viewerUserId,
  );
  const myItems = myParticipant
    ? groupOrder.items
        .filter((gi) => gi.participantId === myParticipant.id)
        .map((gi) => ({
          id: gi.id,
          dishId: gi.dish.id,
          dishName: gi.dish.name,
          unitPrice: gi.dish.price,
          quantity: gi.quantity,
          lineTotal: gi.dish.price * gi.quantity,
        }))
    : [];
  const mySubtotal = myItems.reduce((sum, item) => sum + item.lineTotal, 0);

  return {
    ...baseOrder,
    groupInfo: {
      shareCode: groupOrder.shareCode,
      role: isOrganizer ? ("organizer" as const) : ("participant" as const),
      participants: groupOrder.participants.map((p) => ({
        displayName: p.displayName,
        isOrganizer: p.isOrganizer,
      })),
      myItems,
      mySubtotal,
    },
  };
}

export async function listUserOrders(userId: string) {
  const orders = await prisma.order.findMany({
    where: {
      OR: [
        { userId },
        {
          groupOrder: {
            participants: {
              some: { userId },
            },
          },
        },
      ],
    },
    orderBy: { placedAt: "desc" },
    include: {
      items: true,
      groupOrder: {
        include: {
          participants: {
            orderBy: { joinedAt: "asc" },
            select: {
              id: true,
              userId: true,
              displayName: true,
              isOrganizer: true,
            },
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

  return orders.map((order) => formatOrderForUser(order, userId));
}

export async function getUserOrderById(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      OR: [
        { userId },
        {
          groupOrder: {
            participants: {
              some: { userId },
            },
          },
        },
      ],
    },
    include: {
      items: true,
      groupOrder: {
        include: {
          participants: {
            orderBy: { joinedAt: "asc" },
            select: {
              id: true,
              userId: true,
              displayName: true,
              isOrganizer: true,
            },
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

  if (!order) {
    throw notFound("Order not found");
  }

  return formatOrderForUser(order, userId);
}

export async function cancelUserOrder(
  userId: string,
  orderId: string,
  input: CancelOrderInput,
) {
  const updated = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, userId },
    });

    if (!order) {
      throw notFound("Order not found");
    }

    if (!CANCELLABLE_STATUSES.has(order.status)) {
      throw new AppError(
        409,
        "INVALID_ORDER_STATE",
        `Order cannot be cancelled once it is ${order.status}.`,
      );
    }

    return tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancellationReason: input.reason ?? "Cancelled by customer",
      },
      include: { items: true },
    });
  });

  await notifyOrderLifecycleTransition(updated.id, "CANCELLED").catch(() => {});
  return updated;
}

export async function advanceUserOrderStatus(userId: string, orderId: string) {
  const updated = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, userId },
    });

    if (!order) {
      throw notFound("Order not found");
    }

    const next = NEXT_STATUS[order.status];
    if (!next) {
      throw new AppError(
        409,
        "INVALID_ORDER_STATE",
        `Order in state ${order.status} cannot advance further.`,
      );
    }

    const now = new Date();
    const timestampField =
      next === "ACCEPTED"
        ? { acceptedAt: now }
        : next === "PREPARING"
          ? { preparingAt: now }
          : next === "OUT_FOR_DELIVERY"
            ? { outForDeliveryAt: now }
            : { deliveredAt: now };

    return tx.order.update({
      where: { id: order.id },
      data: { status: next, ...timestampField },
      include: { items: true },
    });
  });

  await notifyOrderLifecycleTransition(updated.id, updated.status).catch(() => {});
  return updated;
}
