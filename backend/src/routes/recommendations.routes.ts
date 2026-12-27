import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { optionalAuth } from "../middleware/auth";
import { getContextualRecommendations } from "../services/recommendations.service";

const querySchema = z.object({
  city: z.string().trim().max(64).optional(),
  hour: z.coerce.number().int().min(0).max(23).optional(),
  limit: z.coerce.number().int().min(1).max(12).optional(),
});

export const recommendationsRouter = Router();

recommendationsRouter.get(
  "/contextual",
  optionalAuth,
  async (req: Request, res: Response) => {
    const query = querySchema.parse(req.query);
    const result = await getContextualRecommendations(query, req.user);
    res.status(200).json(result);
  },
);
