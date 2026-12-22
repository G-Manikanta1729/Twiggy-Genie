import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import {
  handleCreateAddress,
  handleDeleteAddress,
  handleGetMe,
  handleGetProfile,
  handleListAddresses,
  handleLogin,
  handleLogout,
  handleRegister,
  handleUpdateAddress,
  handleUpdateProfile,
} from "../controllers/auth.controller";

export const authRouter = Router();

authRouter.post("/register", handleRegister);
authRouter.post("/login", handleLogin);
authRouter.post("/logout", requireAuth, handleLogout);
authRouter.get("/me", requireAuth, handleGetMe);

export const profileRouter = Router();

profileRouter.use(requireAuth);
profileRouter.get("/", handleGetProfile);
profileRouter.patch("/", handleUpdateProfile);
profileRouter.get("/addresses", handleListAddresses);
profileRouter.post("/addresses", handleCreateAddress);
profileRouter.patch("/addresses/:id", handleUpdateAddress);
profileRouter.delete("/addresses/:id", handleDeleteAddress);
