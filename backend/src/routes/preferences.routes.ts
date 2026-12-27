import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { unauthorized } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import {
  getLearnedFoodPreferences,
  recordDishFeedback,
  resetLearnedPreferences,
} from "../services/preferences.service";

const feedbackSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  liked: z.boolean(),
});

export const preferencesRouter = Router();

preferencesRouter.use(requireAuth);

preferencesRouter.get("/", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const learned = await getLearnedFoodPreferences(req.user);
  res.status(200).json({ learned });
});

preferencesRouter.post("/feedback", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const input = feedbackSchema.parse(req.body);
  const result = await recordDishFeedback(
    req.user.id,
    input.dishId,
    input.liked,
  );
  res.status(200).json(result);
});

preferencesRouter.delete("/learned", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await resetLearnedPreferences(req.user.id);
  res.status(200).json(result);
});
