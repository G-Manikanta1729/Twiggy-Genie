import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { badRequest, unauthorized } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import {
  addFavoriteDish,
  addFavoriteRestaurant,
  executeReorder,
  followRestaurant,
  listUserFavoritesAndFollows,
  removeFavoriteDish,
  removeFavoriteRestaurant,
  unfollowRestaurant,
  validateReorder,
} from "../services/favorites.service";

const reorderBodySchema = z.object({
  replaceCart: z.boolean().optional().default(false),
});

function getParam(req: Request, key: string): string {
  const val = req.params[key];
  if (typeof val !== "string" || !val.trim()) {
    throw badRequest(`Invalid ${key}`);
  }
  return val.trim();
}

export const favoritesRouter = Router();

favoritesRouter.use(requireAuth);

favoritesRouter.get("/", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const data = await listUserFavoritesAndFollows(req.user);
  res.status(200).json(data);
});

favoritesRouter.post("/restaurants/:id", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await addFavoriteRestaurant(req.user.id, getParam(req, "id"));
  res.status(201).json(result);
});

favoritesRouter.delete("/restaurants/:id", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await removeFavoriteRestaurant(req.user.id, getParam(req, "id"));
  res.status(200).json(result);
});

favoritesRouter.post("/dishes/:id", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await addFavoriteDish(req.user.id, getParam(req, "id"));
  res.status(201).json(result);
});

favoritesRouter.delete("/dishes/:id", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await removeFavoriteDish(req.user.id, getParam(req, "id"));
  res.status(200).json(result);
});

favoritesRouter.post("/follow/:id", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await followRestaurant(req.user.id, getParam(req, "id"));
  res.status(201).json(result);
});

favoritesRouter.delete("/follow/:id", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await unfollowRestaurant(req.user.id, getParam(req, "id"));
  res.status(200).json(result);
});

favoritesRouter.get("/reorder/:orderId", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const plan = await validateReorder(req.user, getParam(req, "orderId"));
  res.status(200).json({ plan });
});

favoritesRouter.post("/reorder/:orderId", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const body = reorderBodySchema.parse(req.body ?? {});
  const result = await executeReorder(
    req.user,
    getParam(req, "orderId"),
    body.replaceCart,
  );
  res.status(200).json(result);
});
