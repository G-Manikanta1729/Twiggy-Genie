import type { Request, Response } from "express";
import { badRequest, unauthorized } from "../lib/errors";
import {
  cancelOrderSchema,
  placeOrderSchema,
  previewOrderSchema,
} from "../schemas/cart.schema";
import {
  advanceUserOrderStatus,
  cancelUserOrder,
  getUserOrderById,
  isOrderFastForwardEnabled,
  listUserOrders,
  placeOrder,
  previewOrder,
} from "../services/order.service";

function getUser(req: Request) {
  if (!req.user) throw unauthorized();
  return req.user;
}

function getOrderIdParam(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || id.trim().length === 0) {
    throw badRequest("Invalid order ID");
  }
  return id.trim();
}

export async function handlePreviewOrder(
  req: Request,
  res: Response,
): Promise<void> {
  const input = previewOrderSchema.parse(req.body ?? {});
  const preview = await previewOrder(getUser(req), input);
  res.status(200).json({ preview });
}

export async function handlePlaceOrder(
  req: Request,
  res: Response,
): Promise<void> {
  const input = placeOrderSchema.parse(req.body);
  const order = await placeOrder(getUser(req), input);
  res.status(201).json({ order });
}

export async function handleListOrders(
  req: Request,
  res: Response,
): Promise<void> {
  const orders = await listUserOrders(getUser(req).id);
  res.status(200).json({
    orders,
    fastForwardEnabled: isOrderFastForwardEnabled(),
  });
}

export async function handleGetOrder(
  req: Request,
  res: Response,
): Promise<void> {
  const orderId = getOrderIdParam(req);
  const order = await getUserOrderById(getUser(req).id, orderId);
  res.status(200).json({ order });
}

export async function handleCancelOrder(
  req: Request,
  res: Response,
): Promise<void> {
  const orderId = getOrderIdParam(req);
  const input = cancelOrderSchema.parse(req.body ?? {});
  const order = await cancelUserOrder(getUser(req).id, orderId, input);
  res.status(200).json({ order });
}

export async function handleAdvanceOrder(
  req: Request,
  res: Response,
): Promise<void> {
  const orderId = getOrderIdParam(req);
  const order = await advanceUserOrderStatus(getUser(req).id, orderId);
  res.status(200).json({ order });
}
