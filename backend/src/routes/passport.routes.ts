import { Router, type Request, type Response } from "express";
import { unauthorized } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import { getFoodPassport } from "../services/passport.service";

export const passportRouter = Router();

passportRouter.get("/", requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const passport = await getFoodPassport(req.user);
  res.status(200).json({ passport });
});
