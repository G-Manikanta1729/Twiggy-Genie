import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { badRequest, unauthorized } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import {
  deleteRestaurantReview,
  getDishReviews,
  getRestaurantReviews,
  submitDishReview,
  submitRestaurantReview,
  updateRestaurantReview,
} from "../services/reviews.service";

const restaurantReviewSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(3).max(600),
});

const dishReviewSchema = z.object({
  orderId: z.string().trim().min(1).max(64),
  dishId: z.string().trim().min(1).max(40),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(3).max(600),
});

const updateReviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional(),
  comment: z.string().trim().min(3).max(600).optional(),
});

function getParam(req: Request, key: string): string {
  const v = req.params[key];
  if (typeof v !== "string" || !v.trim()) throw badRequest(`Invalid ${key}`);
  return v.trim();
}

export const reviewsRouter = Router();

reviewsRouter.get("/restaurants/:restaurantId", async (req: Request, res: Response) => {
  const result = await getRestaurantReviews(getParam(req, "restaurantId"));
  res.status(200).json(result);
});

reviewsRouter.get("/dishes/:dishId", async (req: Request, res: Response) => {
  const result = await getDishReviews(getParam(req, "dishId"));
  res.status(200).json(result);
});

reviewsRouter.post("/restaurants", requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const input = restaurantReviewSchema.parse(req.body);
  const review = await submitRestaurantReview(req.user.id, input);
  res.status(201).json({ review });
});

reviewsRouter.patch("/restaurants/:reviewId", requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const input = updateReviewSchema.parse(req.body);
  const review = await updateRestaurantReview(
    req.user.id,
    getParam(req, "reviewId"),
    input,
  );
  res.status(200).json({ review });
});

reviewsRouter.delete("/restaurants/:reviewId", requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await deleteRestaurantReview(
    req.user.id,
    getParam(req, "reviewId"),
  );
  res.status(200).json(result);
});

reviewsRouter.post("/dishes", requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const input = dishReviewSchema.parse(req.body);
  const review = await submitDishReview(req.user.id, input);
  res.status(201).json({ review });
});
