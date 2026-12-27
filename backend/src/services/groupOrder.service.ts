import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  AppError,
  badRequest,
  forbidden,
  notFound,
  unauthorized,
} from "../lib/errors";
import { calculateDeliveryEta } from "../lib/geo";
import type { AuthenticatedUser } from "../middleware/auth";
import { calculateDeliveryFee } from "./cart.service";
import { evaluateDishGuardrails } from "./guardrails.service";
import { notifyOrderLifecycleTransition } from "./notifications.service";
import { scheduleOrderLifecycleSimulation } from "./order.service";

const GROUP_TTL_MS = 2 * 60 * 60 * 1000;
const HIGH_VALUE_THRESHOLD = 2000;

function generateShareCode(): string {
  return crypto.randomBytes(12).toString("base64url");
}

function generateParticipantToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export async function createGroupOrder(
  organizer: AuthenticatedUser,
  restaurantId: string,
) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });

  if (!restaurant) {
    throw notFound(`Restaurant ${restaurantId} not found`);
  }
  if (!restaurant.isOpen) {
    throw new AppError(
      400,
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot start a group order.`,
    );
  }

  const shareCode = generateShareCode();
  const participantToken = generateParticipantToken();
  const expiresAt = new Date(Date.now() + GROUP_TTL_MS);

  const created = await prisma.groupOrder.create({
    data: {
      shareCode,
      organizerId: organizer.id,
      restaurantId: restaurant.id,
      status: "OPEN",
      expiresAt,
      participants: {
        create: {
          userId: organizer.id,
          displayName: organizer.name,
          participantToken,
          isOrganizer: true,
        },
      },
    },
    include: {
      participants: true,
    },
  });

  const organizerParticipant = created.participants[0]!;
  const summary = await getGroupOrderSummary(created.shareCode);

  return {
    group: summary,
    participantToken: organizerParticipant.participantToken,
    participantId: organizerParticipant.id,
    sharePath: `/group/${created.shareCode}`,
  };
}

async function findCallerParticipant(
  groupId: string,
  user?: AuthenticatedUser,
  participantToken?: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  if (user) {
    const byUser = await db.groupParticipant.findFirst({
      where: { groupOrderId: groupId, userId: user.id },
    });
    if (byUser) return byUser;
  }

  if (participantToken) {
    const byToken = await db.groupParticipant.findFirst({
      where: { groupOrderId: groupId, participantToken },
    });
    if (
      byToken &&
      (!user || byToken.userId === null || byToken.userId === user.id)
    ) {
      return byToken;
    }
  }

  return null;
}

export async function getGroupOrderSummary(
  shareCode: string,
  auth?: { user?: AuthenticatedUser; participantToken?: string },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      restaurant: true,
      participants: {
        orderBy: { joinedAt: "asc" },
        select: {
          id: true,
          displayName: true,
          isOrganizer: true,
          joinedAt: true,
          userId: true,
        },
      },
      items: {
        orderBy: { createdAt: "asc" },
        include: {
          dish: true,
          participant: {
            select: {
              id: true,
              displayName: true,
              isOrganizer: true,
            },
          },
        },
      },
    },
  });

  if (!group) {
    throw notFound("Group order session not found");
  }

  let status = group.status;
  if (status === "OPEN" && group.expiresAt <= new Date()) {
    await prisma.groupOrder.update({
      where: { id: group.id },
      data: { status: "EXPIRED" },
    });
    status = "EXPIRED";
  }

  let subtotal = 0;
  let maxPrep = 0;

  const items = group.items.map((item) => {
    const lineTotal = item.dish.price * item.quantity;
    subtotal += lineTotal;
    if (item.dish.prepMinutes > maxPrep) {
      maxPrep = item.dish.prepMinutes;
    }
    return {
      id: item.id,
      dishId: item.dish.id,
      dishName: item.dish.name,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      lineTotal,
      vegType: item.dish.vegType,
      jainFriendly: item.dish.jainFriendly,
      participantId: item.participant.id,
      participantName: item.participant.displayName,
    };
  });

  const deliveryFee = calculateDeliveryFee(subtotal);
  const totalAmount = subtotal + deliveryFee;
  const [caller, organizerAddr] = await Promise.all([
    auth?.user || auth?.participantToken
      ? findCallerParticipant(group.id, auth.user, auth.participantToken)
      : Promise.resolve(null),
    prisma.address.findFirst({
      where: { userId: group.organizerId },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      select: { lat: true, lng: true },
    }),
  ]);

  return {
    id: group.id,
    shareCode: group.shareCode,
    status,
    expiresAt: group.expiresAt,
    orderId: group.orderId,
    requiresHighValueApproval: totalAmount > HIGH_VALUE_THRESHOLD,
    callerParticipant: caller
      ? {
          id: caller.id,
          displayName: caller.displayName,
          isOrganizer: caller.isOrganizer,
        }
      : null,
    restaurant: {
      id: group.restaurant.id,
      name: group.restaurant.name,
      city: group.restaurant.city,
      cuisine: group.restaurant.cuisine,
      isOpen: group.restaurant.isOpen,
      rating: group.restaurant.rating,
    },
    // Never expose organizer email, address, or personal order history
    participants: group.participants.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      isOrganizer: p.isOrganizer,
      joinedAt: p.joinedAt,
    })),
    items,
    subtotal,
    deliveryFee,
    totalAmount,
    eta: calculateDeliveryEta({
      prepMinutes: maxPrep || 10,
      restaurantLat: group.restaurant.lat,
      restaurantLng: group.restaurant.lng,
      userLat: organizerAddr?.lat ?? null,
      userLng: organizerAddr?.lng ?? null,
    }),
  };
}

export async function joinGroupOrder(
  shareCode: string,
  input: { displayName?: string },
  user?: AuthenticatedUser,
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { participants: true },
  });

  if (!group) {
    throw notFound("Group order session not found");
  }
  if (group.expiresAt <= new Date() || group.status === "EXPIRED") {
    throw new AppError(400, "GROUP_EXPIRED", "This group order link has expired.");
  }
  if (group.status !== "OPEN") {
    throw new AppError(
      409,
      "GROUP_NOT_OPEN",
      `This group order is ${group.status} and is no longer accepting new participants.`,
    );
  }

  if (user) {
    const existing = group.participants.find((p) => p.userId === user.id);
    if (existing) {
      return {
        participantId: existing.id,
        participantToken: existing.participantToken,
        displayName: existing.displayName,
        isOrganizer: existing.isOrganizer,
      };
    }
  }

  const displayName = (user?.name ?? input.displayName ?? "").trim();
  if (displayName.length < 2) {
    throw badRequest("Please enter your name (at least 2 characters) to join.");
  }

  const participant = await prisma.groupParticipant.create({
    data: {
      groupOrderId: group.id,
      userId: user?.id ?? null,
      displayName,
      participantToken: generateParticipantToken(),
      isOrganizer: false,
    },
  });

  return {
    participantId: participant.id,
    participantToken: participant.participantToken,
    displayName: participant.displayName,
    isOrganizer: participant.isOrganizer,
  };
}

async function resolveCallerParticipant(
  groupId: string,
  user?: AuthenticatedUser,
  participantToken?: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
) {
  const caller = await findCallerParticipant(groupId, user, participantToken, db);
  if (caller) return caller;

  throw unauthorized("Please join this group order before modifying items.");
}

export async function addGroupOrderItem(
  shareCode: string,
  input: { dishId: string; quantity: number },
  auth: { user?: AuthenticatedUser; participantToken?: string },
) {
  await prisma.$transaction(
    async (tx) => {
      const group = await tx.groupOrder.findUnique({
        where: { shareCode },
        include: { restaurant: true, organizer: true },
      });

      if (!group) throw notFound("Group order session not found");
      if (group.expiresAt <= new Date() || group.status === "EXPIRED") {
        throw new AppError(400, "GROUP_EXPIRED", "This group order has expired.");
      }
      if (group.status !== "OPEN") {
        throw new AppError(
          409,
          "GROUP_LOCKED",
          `Group order is ${group.status} and cannot be modified.`,
        );
      }
      if (!group.restaurant.isOpen) {
        throw new AppError(
          400,
          "RESTAURANT_CLOSED",
          `${group.restaurant.name} is currently closed.`,
        );
      }

      const participant = await resolveCallerParticipant(
        group.id,
        auth.user,
        auth.participantToken,
        tx,
      );

      const dish = await tx.dish.findUnique({ where: { id: input.dishId } });
      if (!dish || dish.restaurantId !== group.restaurantId) {
        throw badRequest(
          `Dish ${input.dishId} does not belong to ${group.restaurant.name}.`,
        );
      }

      // Enforce caller's guardrails if authenticated, and always enforce organizer's allergen/diet rules
      const profileToCheck = auth.user ?? group.organizer;
      const safety = evaluateDishGuardrails(dish, {
        diet: profileToCheck.diet,
        allergens: Array.from(
          new Set([
            ...group.organizer.allergens,
            ...(auth.user?.allergens ?? []),
          ]),
        ),
      });

      if (!safety.safe) {
        throw new AppError(
          400,
          "GUARDRAIL_VIOLATION",
          `Cannot add ${dish.name}: ${safety.reasons.join("; ")}`,
        );
      }

      const existing = await tx.groupOrderItem.findUnique({
        where: {
          groupOrderId_participantId_dishId: {
            groupOrderId: group.id,
            participantId: participant.id,
            dishId: dish.id,
          },
        },
      });

      const nextQty = (existing?.quantity ?? 0) + input.quantity;
      if (nextQty > 20) {
        throw badRequest("Maximum quantity per dish per participant is 20");
      }

      if (existing) {
        await tx.groupOrderItem.update({
          where: { id: existing.id },
          data: { quantity: nextQty },
        });
      } else {
        await tx.groupOrderItem.create({
          data: {
            groupOrderId: group.id,
            participantId: participant.id,
            dishId: dish.id,
            quantity: input.quantity,
          },
        });
      }
    },
    { maxWait: 10000, timeout: 15000 },
  );

  return getGroupOrderSummary(shareCode, auth);
}

export async function updateGroupOrderItem(
  shareCode: string,
  itemId: string,
  quantity: number,
  auth: { user?: AuthenticatedUser; participantToken?: string },
) {
  await prisma.$transaction(
    async (tx) => {
      const group = await tx.groupOrder.findUnique({ where: { shareCode } });
      if (!group) throw notFound("Group order session not found");
      if (group.status !== "OPEN" || group.expiresAt <= new Date()) {
        throw new AppError(
          409,
          "GROUP_LOCKED",
          "Group order is locked or expired and cannot be modified.",
        );
      }

      const participant = await resolveCallerParticipant(
        group.id,
        auth.user,
        auth.participantToken,
        tx,
      );

      const item = await tx.groupOrderItem.findUnique({ where: { id: itemId } });
      if (!item || item.groupOrderId !== group.id) {
        throw notFound("Group order item not found");
      }

      // Strict item ownership check
      if (item.participantId !== participant.id) {
        throw forbidden("You can only modify your own items in this group order.");
      }

      if (quantity === 0) {
        await tx.groupOrderItem.delete({ where: { id: item.id } });
      } else {
        await tx.groupOrderItem.update({
          where: { id: item.id },
          data: { quantity },
        });
      }
    },
    { maxWait: 10000, timeout: 15000 },
  );

  return getGroupOrderSummary(shareCode, auth);
}

export async function setGroupOrderLock(
  shareCode: string,
  organizer: AuthenticatedUser,
  locked: boolean,
) {
  const group = await prisma.groupOrder.findUnique({ where: { shareCode } });
  if (!group) throw notFound("Group order session not found");
  if (group.organizerId !== organizer.id) {
    throw forbidden("Only the group organizer can lock or unlock this order.");
  }
  if (group.status === "CHECKED_OUT" || group.status === "CANCELLED") {
    throw new AppError(
      409,
      "INVALID_GROUP_STATE",
      `Group order is already ${group.status}.`,
    );
  }

  await prisma.groupOrder.update({
    where: { id: group.id },
    data: { status: locked ? "LOCKED" : "OPEN" },
  });

  return getGroupOrderSummary(shareCode);
}

export async function checkoutGroupOrder(
  shareCode: string,
  organizer: AuthenticatedUser,
  input: { addressId?: string; confirmHighValue?: boolean },
) {
  const { createdOrder: order, eta } = await prisma.$transaction(async (tx) => {
    const group = await tx.groupOrder.findUnique({
      where: { shareCode },
      include: {
        restaurant: true,
        items: {
          include: { dish: true },
        },
      },
    });

    if (!group) throw notFound("Group order session not found");
    if (group.organizerId !== organizer.id) {
      throw forbidden("Only the group organizer can place the group order.");
    }
    if (group.status === "CHECKED_OUT" || group.orderId) {
      throw new AppError(
        409,
        "GROUP_ALREADY_CHECKED_OUT",
        "This group order has already been placed.",
      );
    }
    if (group.status === "CANCELLED" || group.status === "EXPIRED" || group.expiresAt <= new Date()) {
      throw new AppError(
        400,
        "GROUP_UNAVAILABLE",
        "This group order is expired or cancelled.",
      );
    }
    if (!group.restaurant.isOpen) {
      throw new AppError(
        400,
        "RESTAURANT_CLOSED",
        `${group.restaurant.name} is currently closed.`,
      );
    }
    if (group.items.length === 0) {
      throw badRequest("Group order has no items yet.");
    }

    // Aggregate quantities per dish for OrderItem snapshots while checking guardrails
    const dishTotals = new Map<
      string,
      { dishId: string; dishName: string; unitPrice: number; quantity: number }
    >();

    let subtotal = 0;
    let maxPrep = 0;

    for (const gi of group.items) {
      const safety = evaluateDishGuardrails(gi.dish, {
        diet: organizer.diet,
        allergens: organizer.allergens,
      });
      if (!safety.safe) {
        throw new AppError(
          400,
          "GUARDRAIL_VIOLATION",
          `Group item ${gi.dish.name} violates organizer safety rules: ${safety.reasons.join(", ")}`,
        );
      }

      subtotal += gi.dish.price * gi.quantity;
      if (gi.dish.prepMinutes > maxPrep) {
        maxPrep = gi.dish.prepMinutes;
      }

      const existing = dishTotals.get(gi.dish.id);
      if (existing) {
        existing.quantity += gi.quantity;
      } else {
        dishTotals.set(gi.dish.id, {
          dishId: gi.dish.id,
          dishName: gi.dish.name,
          unitPrice: gi.dish.price,
          quantity: gi.quantity,
        });
      }
    }

    const deliveryFee = calculateDeliveryFee(subtotal);
    const totalAmount = subtotal + deliveryFee;

    if (totalAmount > organizer.budget) {
      throw new AppError(
        400,
        "BUDGET_EXCEEDED",
        `Group order total ₹${totalAmount} exceeds organizer budget of ₹${organizer.budget}.`,
      );
    }

    if (totalAmount > HIGH_VALUE_THRESHOLD && input.confirmHighValue !== true) {
      throw new AppError(
        400,
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Group order total ₹${totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit confirmation is required.`,
      );
    }

    // Atomic state transition prevents duplicate checkout
    const claimed = await tx.groupOrder.updateMany({
      where: {
        id: group.id,
        status: { in: ["OPEN", "LOCKED"] },
        orderId: null,
      },
      data: { status: "CHECKED_OUT" },
    });

    if (claimed.count !== 1) {
      throw new AppError(
        409,
        "GROUP_ALREADY_CHECKED_OUT",
        "Group order was already checked out.",
      );
    }

    const addr = input.addressId
      ? await tx.address.findFirst({
          where: { id: input.addressId, userId: organizer.id },
        })
      : await tx.address.findFirst({
          where: { userId: organizer.id },
          orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
        });

    const eta = calculateDeliveryEta({
      prepMinutes: maxPrep || 10,
      restaurantLat: group.restaurant.lat,
      restaurantLng: group.restaurant.lng,
      userLat: addr?.lat ?? null,
      userLng: addr?.lng ?? null,
    });

    const itemSnapshots = Array.from(dishTotals.values()).map((item) => ({
      ...item,
      lineTotal: item.unitPrice * item.quantity,
    }));

    const createdOrder = await tx.order.create({
      data: {
        userId: organizer.id,
        restaurantId: group.restaurant.id,
        restaurantName: group.restaurant.name,
        status: "PLACED",
        subtotal,
        deliveryFee,
        totalAmount,
        etaMinutes: eta.etaMinutes,
        deliveryAddress: addr
          ? `${addr.label}: ${addr.line1}${addr.area ? `, ${addr.area}` : ""}, ${addr.city}`
          : null,
        confirmationId: `group:${group.id}`,
        items: {
          create: itemSnapshots,
        },
      },
      include: { items: true },
    });

    await tx.groupOrder.update({
      where: { id: group.id },
      data: { orderId: createdOrder.id },
    });

    return { createdOrder, eta };
  }, { maxWait: 10000, timeout: 15000 });

  await notifyOrderLifecycleTransition(order.id, "PLACED").catch(() => {});
  scheduleOrderLifecycleSimulation(order.id, eta);

  return order;
}
