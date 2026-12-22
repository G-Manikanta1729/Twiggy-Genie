import type { Request, Response } from "express";
import { badRequest, unauthorized } from "../lib/errors";
import {
  addCartItemSchema,
  updateCartItemSchema,
} from "../schemas/cart.schema";
import {
  addToCart,
  clearCart,
  removeCartItem,
  updateCartItemQuantity,
  viewCart,
} from "../services/cart.service";

function getUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}

function getDishIdParam(req: Request): string {
  const dishId = req.params.dishId;
  if (typeof dishId !== "string" || dishId.trim().length === 0) {
    throw badRequest("Invalid dishId parameter");
  }
  return dishId.trim();
}

export async function handleViewCart(
  req: Request,
  res: Response,
): Promise<void> {
  const cart = await viewCart(getUser(req));
  res.status(200).json({ cart });
}

export async function handleAddCartItem(
  req: Request,
  res: Response,
): Promise<void> {
  const input = addCartItemSchema.parse(req.body);
  const cart = await addToCart(getUser(req), input);
  res.status(200).json({ cart });
}

export async function handleUpdateCartItem(
  req: Request,
  res: Response,
): Promise<void> {
  const dishId = getDishIdParam(req);
  const input = updateCartItemSchema.parse(req.body);
  const cart = await updateCartItemQuantity(getUser(req), dishId, input);
  res.status(200).json({ cart });
}

export async function handleRemoveCartItem(
  req: Request,
  res: Response,
): Promise<void> {
  const dishId = getDishIdParam(req);
  const cart = await removeCartItem(getUser(req), dishId);
  res.status(200).json({ cart });
}

export async function handleClearCart(
  req: Request,
  res: Response,
): Promise<void> {
  const cart = await clearCart(getUser(req));
  res.status(200).json({ cart });
}
