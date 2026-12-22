import { Router } from "express";
import { handleEvalToken } from "../controllers/auth.controller";

export const evalRouter = Router();

evalRouter.post("/token", handleEvalToken);
