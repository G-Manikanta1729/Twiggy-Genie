import { z } from "zod";
import { normalizeCity } from "../lib/constants";

const booleanQuery = z
  .enum(["true", "false"])
  .transform((v) => v === "true");

export const listRestaurantsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  city: z
    .string()
    .trim()
    .max(64)
    .transform((v) => (v ? normalizeCity(v) : undefined))
    .optional(),
  cuisine: z.string().trim().max(64).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxPrice: z.coerce.number().int().min(1).max(50000).optional(),
  onlyOpen: booleanQuery.optional(),
  vegOnly: booleanQuery.optional(),
  jainOnly: booleanQuery.optional(),
  respectProfile: booleanQuery.optional(),
  sortBy: z
    .enum(["rating_desc", "price_asc", "price_desc", "name_asc"])
    .default("rating_desc"),
  page: z.coerce.number().int().min(1).max(100).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const restaurantMenuQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  vegType: z.enum(["veg", "egg", "nonveg"]).optional(),
  jainOnly: booleanQuery.optional(),
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxPrice: z.coerce.number().int().min(1).max(50000).optional(),
  respectProfile: booleanQuery.optional(),
  onlySafe: booleanQuery.optional(),
  sortBy: z
    .enum(["rating_desc", "price_asc", "price_desc", "spice_asc"])
    .default("rating_desc"),
});

export type ListRestaurantsQuery = z.infer<typeof listRestaurantsQuerySchema>;
export type RestaurantMenuQuery = z.infer<typeof restaurantMenuQuerySchema>;
