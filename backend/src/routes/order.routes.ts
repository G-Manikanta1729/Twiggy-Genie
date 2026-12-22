import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import {
  handleAdvanceOrder,
  handleCancelOrder,
  handleGetOrder,
  handleListOrders,
  handlePlaceOrder,
  handlePreviewOrder,
} from "../controllers/order.controller";

export const orderRouter = Router();

orderRouter.use(requireAuth);
orderRouter.post("/preview", handlePreviewOrder);
orderRouter.post("/", handlePlaceOrder);
orderRouter.get("/", handleListOrders);
orderRouter.get("/:id", handleGetOrder);
orderRouter.post("/:id/cancel", handleCancelOrder);
orderRouter.post("/:id/advance", handleAdvanceOrder);
