import crypto from "node:crypto";
import { prisma } from "../lib/prisma";
import { AppError, badRequest, conflict, notFound } from "../lib/errors";
import { calculateDeliveryEta, type EtaEstimate } from "../lib/geo";
import type { AuthenticatedUser } from "../middleware/auth";
import type { AddCartItemInput, UpdateCartItemInput } from "../schemas/cart.schema";
import { evaluateDishGuardrails } from "./guardrails.service";

export const FREE_DELIVERY_THRESHOLD = 499;
export const STANDARD_DELIVERY_FEE = 35;

export function calculateDeliveryFee(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
}

export function computeCartHash(input: {
  restaurantId: string;
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>;
  deliveryFee: number;
  totalAmount: number;
}): string {
  const sorted = [...input.items].sort((a, b) =>
    a.dishId.localeCompare(b.dishId),
  );
  const canonical = JSON.stringify({
    restaurantId: input.restaurantId,
    items: sorted.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
    deliveryFee: input.deliveryFee,
    totalAmount: input.totalAmount,
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export interface CartItemView {
  dishId: string;
  dishName: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
  safety: {
    safe: boolean;
    reasons: string[];
  };
}

export interface CartView {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  } | null;
  items: CartItemView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  freeDeliveryThreshold: number;
  eta: EtaEstimate | null;
  withinBudget: boolean;
  userBudget: number;
}

export async function viewCart(user: AuthenticatedUser): Promise<CartView> {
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
      select: { lat: true, lng: true },
    }),
  ]);

  if (!cart || !cart.restaurant || cart.items.length === 0) {
    return {
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      totalAmount: 0,
      freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
      eta: null,
      withinBudget: true,
      userBudget: user.budget,
    };
  }

  let subtotal = 0;
  let itemCount = 0;
  let maxPrep = 0;

  const items: CartItemView[] = cart.items.map((ci) => {
    const lineTotal = ci.dish.price * ci.quantity;
    subtotal += lineTotal;
    itemCount += ci.quantity;
    if (ci.dish.prepMinutes > maxPrep) {
      maxPrep = ci.dish.prepMinutes;
    }

    const safetyEval = evaluateDishGuardrails(ci.dish, {
      diet: user.diet,
      allergens: user.allergens,
    });

    return {
      dishId: ci.dish.id,
      dishName: ci.dish.name,
      vegType: ci.dish.vegType,
      jainFriendly: ci.dish.jainFriendly,
      allergens: ci.dish.allergens,
      unitPrice: ci.dish.price,
      quantity: ci.quantity,
      lineTotal,
      prepMinutes: ci.dish.prepMinutes,
      safety: {
        safe: safetyEval.safe,
        reasons: safetyEval.reasons,
      },
    };
  });

  const deliveryFee = calculateDeliveryFee(subtotal);
  const totalAmount = subtotal + deliveryFee;

  return {
    restaurant: {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
      cuisine: cart.restaurant.cuisine,
      isOpen: cart.restaurant.isOpen,
    },
    items,
    itemCount,
    subtotal,
    deliveryFee,
    totalAmount,
    freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
    eta: calculateDeliveryEta({
      prepMinutes: maxPrep || 10,
      restaurantLat: cart.restaurant.lat,
      restaurantLng: cart.restaurant.lng,
      userLat: defaultAddress?.lat ?? null,
      userLng: defaultAddress?.lng ?? null,
    }),
    withinBudget: totalAmount <= user.budget,
    userBudget: user.budget,
  };
}

export async function addToCart(
  user: AuthenticatedUser,
  input: AddCartItemInput,
): Promise<CartView> {
  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });

  if (!dish) {
    throw notFound(`Dish ${input.dishId} not found`);
  }

  if (!dish.restaurant.isOpen) {
    throw new AppError(
      400,
      "RESTAURANT_CLOSED",
      `${dish.restaurant.name} is currently closed and cannot accept orders.`,
    );
  }

  // Deterministic dietary + allergen guardrails before adding to cart
  const safety = evaluateDishGuardrails(dish, {
    diet: user.diet,
    allergens: user.allergens,
  });

  if (!safety.safe) {
    throw new AppError(
      400,
      "GUARDRAIL_VIOLATION",
      `Cannot add ${dish.name}: ${safety.reasons.join("; ")}`,
      { reasons: safety.reasons },
    );
  }

  await prisma.$transaction(async (tx) => {
    let cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    if (!cart) {
      cart = await tx.cart.create({
        data: {
          userId: user.id,
          restaurantId: dish.restaurantId,
        },
        include: { items: true },
      });
    } else if (
      cart.restaurantId &&
      cart.restaurantId !== dish.restaurantId &&
      cart.items.length > 0
    ) {
      if (!input.replaceCart) {
        throw conflict(
          `Your cart already contains items from another restaurant. Clear or replace cart to order from ${dish.restaurant.name}.`,
        );
      }
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: dish.restaurantId },
      });
    } else if (!cart.restaurantId) {
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: dish.restaurantId },
      });
    }

    const existingItem = await tx.cartItem.findUnique({
      where: {
        cartId_dishId: { cartId: cart.id, dishId: dish.id },
      },
    });

    const nextQuantity = (existingItem?.quantity ?? 0) + input.quantity;
    if (nextQuantity > 20) {
      throw badRequest("Maximum quantity per dish in cart is 20");
    }

    if (existingItem) {
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: nextQuantity },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          dishId: dish.id,
          quantity: input.quantity,
        },
      });
    }
  });

  return viewCart(user);
}

export async function updateCartItemQuantity(
  user: AuthenticatedUser,
  dishId: string,
  input: UpdateCartItemInput,
): Promise<CartView> {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: { restaurant: true },
  });

  if (!cart) {
    throw notFound("Cart item not found");
  }

  const existing = await prisma.cartItem.findUnique({
    where: { cartId_dishId: { cartId: cart.id, dishId } },
  });

  if (!existing) {
    throw notFound("Cart item not found");
  }

  if (input.quantity === 0) {
    return removeCartItem(user, dishId);
  }

  if (cart.restaurant && !cart.restaurant.isOpen) {
    throw new AppError(
      400,
      "RESTAURANT_CLOSED",
      `${cart.restaurant.name} is currently closed.`,
    );
  }

  await prisma.cartItem.update({
    where: { id: existing.id },
    data: { quantity: input.quantity },
  });

  return viewCart(user);
}

export async function removeCartItem(
  user: AuthenticatedUser,
  dishId: string,
): Promise<CartView> {
  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { userId: user.id } });
    if (!cart) {
      throw notFound("Cart item not found");
    }

    const deleted = await tx.cartItem.deleteMany({
      where: { cartId: cart.id, dishId },
    });

    if (deleted.count === 0) {
      throw notFound("Cart item not found");
    }

    const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
    if (remaining === 0) {
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: null },
      });
    }
  });

  return viewCart(user);
}

export async function clearCart(user: AuthenticatedUser): Promise<CartView> {
  const cart = await prisma.cart.findUnique({ where: { userId: user.id } });
  if (cart) {
    await prisma.$transaction([
      prisma.cartItem.deleteMany({ where: { cartId: cart.id } }),
      prisma.cart.update({
        where: { id: cart.id },
        data: { restaurantId: null },
      }),
    ]);
  }
  return viewCart(user);
}
