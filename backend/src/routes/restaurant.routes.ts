import { Router } from "express";
import { optionalAuth } from "../middleware/auth";
import {
  handleGetMetadata,
  handleGetRestaurant,
  handleGetRestaurantMenu,
  handleListRestaurants,
} from "../controllers/restaurant.controller";

export const restaurantRouter = Router();

restaurantRouter.use(optionalAuth);
restaurantRouter.get("/metadata", handleGetMetadata);
restaurantRouter.get("/", handleListRestaurants);
restaurantRouter.get("/:id", handleGetRestaurant);
restaurantRouter.get("/:id/menu", handleGetRestaurantMenu);
