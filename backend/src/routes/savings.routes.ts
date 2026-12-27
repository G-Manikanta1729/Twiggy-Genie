import { Router, type Request, type Response } from "express";
import { unauthorized } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import { getDiningSavingsSummary } from "../services/savings.service";

export const savingsRouter = Router();

savingsRouter.use(requireAuth);

savingsRouter.get("/", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const summary = await getDiningSavingsSummary(req.user.id);
  res.status(200).json({ summary });
});
