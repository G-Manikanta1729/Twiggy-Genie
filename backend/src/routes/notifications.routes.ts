import { Router, type Request, type Response } from "express";
import { badRequest, unauthorized } from "../lib/errors";
import { requireAuth } from "../middleware/auth";
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/notifications.service";

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

notificationsRouter.get("/", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const result = await listUserNotifications(req.user.id);
  res.status(200).json(result);
});

notificationsRouter.patch("/:id/read", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const id = req.params.id;
  if (typeof id !== "string" || !id.trim()) {
    throw badRequest("Invalid notification ID");
  }
  await markNotificationRead(req.user.id, id.trim());
  res.status(200).json({ ok: true });
});

notificationsRouter.post("/read-all", async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  await markAllNotificationsRead(req.user.id);
  res.status(200).json({ ok: true });
});
