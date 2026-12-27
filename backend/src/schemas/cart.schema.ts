import { z } from "zod";

export const addCartItemSchema = z.object({
  dishId: z.string().trim().min(1, "dishId is required").max(40),
  quantity: z.coerce
    .number()
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1")
    .max(20, "Maximum 20 units per dish")
    .default(1),
  replaceCart: z.boolean().optional().default(false),
});

export const updateCartItemSchema = z.object({
  quantity: z.coerce
    .number()
    .int("Quantity must be a whole number")
    .min(0, "Quantity cannot be negative")
    .max(20, "Maximum 20 units per dish"),
});

export const previewOrderSchema = z.object({
  addressId: z.string().trim().min(1).max(64).optional(),
});

export const placeOrderSchema = z.object({
  confirmationId: z
    .string()
    .trim()
    .min(1, "confirmationId is required")
    .max(64),
  addressId: z.string().trim().min(1).max(64).optional(),
  confirmHighValue: z.boolean().optional().default(false),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;
export type PreviewOrderInput = z.infer<typeof previewOrderSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
