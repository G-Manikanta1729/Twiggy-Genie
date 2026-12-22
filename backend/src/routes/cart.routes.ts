import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import {
  handleAddCartItem,
  handleClearCart,
  handleRemoveCartItem,
  handleUpdateCartItem,
  handleViewCart,
} from "../controllers/cart.controller";

export const cartRouter = Router();

cartRouter.use(requireAuth);
cartRouter.get("/", handleViewCart);
cartRouter.post("/items", handleAddCartItem);
cartRouter.patch("/items/:dishId", handleUpdateCartItem);
cartRouter.delete("/items/:dishId", handleRemoveCartItem);
cartRouter.delete("/", handleClearCart);
