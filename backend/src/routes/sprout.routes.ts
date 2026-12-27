import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { AppError, badRequest, unauthorized } from "../lib/errors";
import { sanitizeProviderErrorText } from "../agent/providers/types";
import { optionalAuth, requireAuth } from "../middleware/auth";
import {
  createUserConversation,
  deleteUserConversation,
  getUserConversation,
  listUserConversations,
  runSproutTurn,
  transcribeAudioBase64,
} from "../agent/sprout.service";

const chatBodySchema = z.object({
  message: z.string().trim().min(1, "Message is required").max(2000),
  conversationId: z.string().trim().min(1).max(64).optional(),
  context: z
    .object({
      currentPath: z.string().trim().max(200).optional(),
      currentRestaurantId: z.string().trim().max(40).optional(),
      activeHubTab: z.string().trim().max(40).optional(),
      activeIngredients: z.array(z.string().trim().max(40)).max(20).optional(),
      selectedMood: z.string().trim().max(40).optional(),
    })
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      }),
    )
    .max(12)
    .optional(),
});

const transcribeBodySchema = z.object({
  audioBase64: z.string().min(10).max(10_000_000),
  mimeType: z.string().max(80).optional().default("audio/webm"),
});

export const sproutRouter = Router();

sproutRouter.get(
  "/conversations",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const conversations = await listUserConversations(req.user.id);
    res.status(200).json({ conversations });
  },
);

sproutRouter.post(
  "/conversations",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const conversation = await createUserConversation(req.user.id);
    res.status(201).json({ conversation });
  },
);

sproutRouter.get(
  "/conversations/:id",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const id = req.params.id;
    if (typeof id !== "string" || !id.trim()) {
      throw badRequest("Invalid conversation ID");
    }
    const conversation = await getUserConversation(req.user.id, id.trim());
    res.status(200).json({ conversation });
  },
);

sproutRouter.delete(
  "/conversations/:id",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const id = req.params.id;
    if (typeof id !== "string" || !id.trim()) {
      throw badRequest("Invalid conversation ID");
    }
    await deleteUserConversation(req.user.id, id.trim());
    res.status(200).json({ message: "Conversation deleted" });
  },
);

sproutRouter.post(
  "/transcribe",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = transcribeBodySchema.parse(req.body);
    const text = await transcribeAudioBase64(input.audioBase64, input.mimeType);
    res.status(200).json({ text });
  },
);

sproutRouter.post(
  "/chat",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = chatBodySchema.parse(req.body);

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      await runSproutTurn({
        user: req.user,
        message: input.message,
        conversationId: input.conversationId,
        context: input.context,
        history: input.history,
        signal: controller.signal,
        onEvent: (ev) => {
          sendEvent(ev.type, ev);
        },
      });
    } catch (err) {
      if (err instanceof AppError && err.code === "REQUEST_ABORTED") {
        return;
      }
      const raw = err instanceof Error ? sanitizeProviderErrorText(err.message) : "";
      const isInternalToolError =
        raw.includes("tool_use_failed") ||
        raw.includes("Tool call validation failed") ||
        raw.includes("did not match schema");
      const message = isInternalToolError
        ? "I had trouble understanding that request's parameters. Could you please rephrase or ask about your orders, cart, or restaurants?"
        : err instanceof AppError
          ? err.message
          : "Sprout encountered a temporary error. Please try again shortly.";
      sendEvent("error", { type: "error", message });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  },
);
