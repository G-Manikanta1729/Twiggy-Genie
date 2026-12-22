import { z } from "zod";
import { DIET_TYPES, normalizeAllergens, normalizeCity } from "../lib/constants";

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Please enter a valid email address")
  .max(254, "Email address is too long");

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

const citySchema = z
  .string()
  .trim()
  .min(2, "City name must be at least 2 characters")
  .max(64, "City name is too long")
  .transform(normalizeCity);

const allergensSchema = z
  .array(z.string().trim().min(1).max(40))
  .max(20, "Too many allergens specified")
  .transform(normalizeAllergens);

const budgetSchema = z.coerce
  .number()
  .int("Budget must be a whole number in rupees")
  .min(50, "Budget must be at least ₹50")
  .max(50000, "Budget cannot exceed ₹50,000");

export const dietSchema = z.enum(DIET_TYPES, {
  message: "Diet must be one of: veg, jain, eggetarian, nonveg",
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(80, "Name is too long"),
  email: emailSchema,
  password: passwordSchema,
  city: citySchema.default("Bengaluru"),
  diet: dietSchema.default("veg"),
  allergens: allergensSchema.default([]),
  budget: budgetSchema.default(500),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
});

export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(80, "Name is too long")
      .optional(),
    city: citySchema.optional(),
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    budget: budgetSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one profile field to update",
  });

export const createAddressSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Address label is required (e.g., Home, Work)")
    .max(40, "Label is too long"),
  line1: z
    .string()
    .trim()
    .min(5, "Street address must be at least 5 characters")
    .max(200, "Street address is too long"),
  area: z.string().trim().max(80, "Area is too long").optional().nullable(),
  city: citySchema,
  pincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Pincode must be a 6-digit number")
    .optional()
    .nullable(),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lng: z.coerce.number().min(-180).max(180).optional().nullable(),
  isDefault: z.boolean().optional().default(false),
});

export const updateAddressSchema = z
  .object({
    label: z.string().trim().min(1).max(40).optional(),
    line1: z.string().trim().min(5).max(200).optional(),
    area: z.string().trim().max(80).optional().nullable(),
    city: citySchema.optional(),
    pincode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Pincode must be a 6-digit number")
      .optional()
      .nullable(),
    lat: z.coerce.number().min(-90).max(90).optional().nullable(),
    lng: z.coerce.number().min(-180).max(180).optional().nullable(),
    isDefault: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one address field to update",
  });

export const evalTokenSchema = z.object({
  diet: dietSchema,
  allergens: allergensSchema.default([]),
  city: citySchema.default("Bengaluru"),
  budget: budgetSchema.default(500),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
export type EvalTokenInput = z.infer<typeof evalTokenSchema>;
