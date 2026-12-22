import type { Request, Response } from "express";
import { badRequest } from "../lib/errors";
import {
  listRestaurantsQuerySchema,
  restaurantMenuQuerySchema,
} from "../schemas/restaurant.schema";
import {
  getDiscoveryMetadata,
  getRestaurantById,
  getRestaurantMenu,
  listRestaurants,
} from "../services/restaurant.service";

function getParamId(req: Request): string {
  const id = req.params.id;
  if (typeof id !== "string" || id.trim().length === 0) {
    throw badRequest("Invalid restaurant ID");
  }
  return id.trim();
}

export async function handleGetMetadata(
  _req: Request,
  res: Response,
): Promise<void> {
  const metadata = await getDiscoveryMetadata();
  res.status(200).json(metadata);
}

export async function handleListRestaurants(
  req: Request,
  res: Response,
): Promise<void> {
  const query = listRestaurantsQuerySchema.parse(req.query);
  const result = await listRestaurants(query, req.user);
  res.status(200).json(result);
}

export async function handleGetRestaurant(
  req: Request,
  res: Response,
): Promise<void> {
  const id = getParamId(req);
  const result = await getRestaurantById(id, req.user);
  res.status(200).json(result);
}

export async function handleGetRestaurantMenu(
  req: Request,
  res: Response,
): Promise<void> {
  const id = getParamId(req);
  const query = restaurantMenuQuerySchema.parse(req.query);
  const result = await getRestaurantMenu(id, query, req.user);
  res.status(200).json(result);
}
