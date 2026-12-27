import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { optionalAuth, requireAuth } from "../middleware/auth";
import {
  dishComparePrepareSchema,
  dishCompareReportSchema,
  generateDishComparisonReport,
  prepareDishComparison,
} from "../services/dishCompare.service";
import {
  compareRestaurants,
  discoverByIngredients,
  discoverByMood,
  generateMealPlan,
  MOOD_CATALOG,
  optimizeBudget,
  replaceMealOptions,
} from "../services/intelligence.service";

const mealSlotEnum = z.enum(["breakfast", "lunch", "evening_snacks", "dinner"]);

const mealPlanSchema = z.object({
  city: z.string().trim().max(64).optional(),
  totalBudget: z.coerce.number().int().min(50).max(50000).optional(),
  meals: z.array(mealSlotEnum).min(1).max(4).optional(),
  excludeDishIds: z.array(z.string().trim()).max(20).optional(),
});

const replaceMealSchema = z.object({
  city: z.string().trim().max(64).optional(),
  meal: mealSlotEnum,
  maxPrice: z.coerce.number().int().min(50).max(50000),
  excludeDishIds: z.array(z.string().trim()).max(20).optional(),
});

const ingredientsSchema = z.object({
  ingredients: z.array(z.string().trim().min(1)).min(1).max(20),
  city: z.string().trim().max(64).optional(),
  maxPrice: z.coerce.number().int().min(50).max(50000).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

const moodSchema = z.object({
  mood: z.string().trim().min(1).max(40),
  city: z.string().trim().max(64).optional(),
  maxPrice: z.coerce.number().int().min(50).max(50000).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

const compareSchema = z.object({
  restaurantIds: z.array(z.string().trim().min(1)).min(2).max(4).optional(),
  city: z.string().trim().max(64).optional(),
  priority: z
    .enum([
      "lowest_price",
      "dietary_compatibility",
      "spiciest",
      "highest_rating",
      "budget_fit",
      "preferred_cuisine",
    ])
    .optional(),
  preferredCuisine: z.string().trim().max(64).optional(),
});

const budgetOptimizeSchema = z.object({
  budget: z.coerce.number().int().min(50).max(50000).optional(),
  city: z.string().trim().max(64).optional(),
  restaurantId: z.string().trim().max(40).optional(),
  mode: z.enum(["discover", "optimize_cart"]).optional(),
});

export const intelligenceRouter = Router();

intelligenceRouter.post(
  "/meal-plan",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = mealPlanSchema.parse(req.body ?? {});
    const plan = await generateMealPlan(input, req.user);
    res.status(200).json({ plan });
  },
);

intelligenceRouter.post(
  "/meal-plan/replace",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = replaceMealSchema.parse(req.body);
    const result = await replaceMealOptions(input, req.user);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/ingredients",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = ingredientsSchema.parse(req.body);
    const result = await discoverByIngredients(input, req.user);
    res.status(200).json(result);
  },
);

intelligenceRouter.get("/moods", (_req: Request, res: Response) => {
  res.status(200).json({ moods: MOOD_CATALOG });
});

intelligenceRouter.post(
  "/mood",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = moodSchema.parse(req.body);
    const result = await discoverByMood(input, req.user);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/arena/compare",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = compareSchema.parse(req.body ?? {});
    const result = await compareRestaurants(input, req.user);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/budget-optimize",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = budgetOptimizeSchema.parse(req.body ?? {});
    const result = await optimizeBudget(input, req.user);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/dish-compare/prepare",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = dishComparePrepareSchema.parse(req.body ?? {});
    const result = await prepareDishComparison(req.user, input.dishIds);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/dish-compare/report",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = dishCompareReportSchema.parse(req.body ?? {});
    const result = await generateDishComparisonReport(req.user, input);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/budget-optimize/cart",
  requireAuth,
  async (req: Request, res: Response) => {
    const input = budgetOptimizeSchema.parse({
      ...(req.body ?? {}),
      mode: "optimize_cart",
    });
    const result = await optimizeBudget(input, req.user);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/dish-compare/prepare",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = dishComparePrepareSchema.parse(req.body ?? {});
    const result = await prepareDishComparison(req.user, input.dishIds);
    res.status(200).json(result);
  },
);

intelligenceRouter.post(
  "/dish-compare/report",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = dishCompareReportSchema.parse(req.body ?? {});
    const result = await generateDishComparisonReport(req.user, input);
    res.status(200).json(result);
  },
);
