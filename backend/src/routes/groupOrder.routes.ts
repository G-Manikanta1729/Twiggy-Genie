import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { badRequest, unauthorized } from "../lib/errors";
import { optionalAuth, requireAuth } from "../middleware/auth";
import {
  addGroupOrderItem,
  checkoutGroupOrder,
  createGroupOrder,
  getGroupOrderSummary,
  joinGroupOrder,
  setGroupOrderLock,
  updateGroupOrderItem,
} from "../services/groupOrder.service";
import {
  finalizeGroupPoll,
  getGroupPollSummary,
  startGroupPoll,
  voteGroupPoll,
} from "../services/groupPoll.service";
import {
  addGuidedPollSelectionsToCart,
  approveGuidedRecommendation,
  discoverGuidedPollDishes,
  getGuidedPollState,
  markSelectionsComplete,
  reopenGuidedPoll,
  runGuidedPollAnalysis,
  saveGuidedPreferences,
  upsertGuidedPollSelection,
} from "../services/guidedPoll.service";
import { getGroupTasteCompatibility } from "../services/sproutAdvanced.service";

const createGroupSchema = z.object({
  restaurantId: z.string().trim().min(1).max(40),
});

const joinGroupSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
});

const addItemSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.coerce.number().int().min(1).max(20).default(1),
});

const updateItemSchema = z.object({
  quantity: z.coerce.number().int().min(0).max(20),
});

const lockSchema = z.object({
  locked: z.boolean().default(true),
});

const checkoutSchema = z.object({
  addressId: z.string().trim().min(1).max(64).optional(),
  confirmHighValue: z.boolean().optional().default(false),
});

function getShareCode(req: Request): string {
  const code = req.params.shareCode;
  if (typeof code !== "string" || !code.trim()) {
    throw badRequest("Invalid shareCode");
  }
  return code.trim();
}

function getParticipantToken(req: Request): string | undefined {
  const raw = req.headers["x-participant-token"];
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

export const groupOrderRouter = Router();

groupOrderRouter.post("/", requireAuth, async (req: Request, res: Response) => {
  if (!req.user) throw unauthorized();
  const input = createGroupSchema.parse(req.body);
  const result = await createGroupOrder(req.user, input.restaurantId);
  res.status(201).json(result);
});

groupOrderRouter.get(
  "/:shareCode",
  optionalAuth,
  async (req: Request, res: Response) => {
    const group = await getGroupOrderSummary(getShareCode(req), {
      user: req.user,
      participantToken: getParticipantToken(req),
    });
    res.status(200).json({ group });
  },
);

groupOrderRouter.post(
  "/:shareCode/join",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = joinGroupSchema.parse(req.body ?? {});
    const participant = await joinGroupOrder(
      getShareCode(req),
      input,
      req.user,
    );
    res.status(200).json({ participant });
  },
);

groupOrderRouter.post(
  "/:shareCode/items",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = addItemSchema.parse(req.body);
    const group = await addGroupOrderItem(getShareCode(req), input, {
      user: req.user,
      participantToken: getParticipantToken(req),
    });
    res.status(200).json({ group });
  },
);

groupOrderRouter.patch(
  "/:shareCode/items/:itemId",
  optionalAuth,
  async (req: Request, res: Response) => {
    const itemId = req.params.itemId;
    if (typeof itemId !== "string" || !itemId.trim()) {
      throw badRequest("Invalid itemId");
    }
    const input = updateItemSchema.parse(req.body);
    const group = await updateGroupOrderItem(
      getShareCode(req),
      itemId.trim(),
      input.quantity,
      {
        user: req.user,
        participantToken: getParticipantToken(req),
      },
    );
    res.status(200).json({ group });
  },
);

groupOrderRouter.delete(
  "/:shareCode/items/:itemId",
  optionalAuth,
  async (req: Request, res: Response) => {
    const itemId = req.params.itemId;
    if (typeof itemId !== "string" || !itemId.trim()) {
      throw badRequest("Invalid itemId");
    }
    const group = await updateGroupOrderItem(
      getShareCode(req),
      itemId.trim(),
      0,
      {
        user: req.user,
        participantToken: getParticipantToken(req),
      },
    );
    res.status(200).json({ group });
  },
);

groupOrderRouter.post(
  "/:shareCode/lock",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const input = lockSchema.parse(req.body ?? {});
    const group = await setGroupOrderLock(
      getShareCode(req),
      req.user,
      input.locked,
    );
    res.status(200).json({ group });
  },
);

groupOrderRouter.post(
  "/:shareCode/checkout",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const input = checkoutSchema.parse(req.body ?? {});
    const order = await checkoutGroupOrder(getShareCode(req), req.user, input);
    res.status(201).json({ order });
  },
);

const startPollSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  options: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        cuisine: z.string().trim().max(40).optional(),
        restaurantId: z.string().trim().max(40).optional(),
        dietFocus: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
        maxBudget: z.coerce.number().int().min(50).max(5000).optional(),
        spiceLevel: z.coerce.number().int().min(1).max(5).optional(),
      }),
    )
    .min(2)
    .max(6)
    .optional(),
});

const votePollSchema = z.object({
  optionId: z.string().trim().min(1).max(64),
  preferredCuisine: z.string().trim().max(40).optional(),
  preferredDiet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  preferredBudget: z.coerce.number().int().min(50).max(5000).optional(),
  preferredSpice: z.coerce.number().int().min(1).max(5).optional(),
});

const finalizePollSchema = z.object({
  restaurantId: z.string().trim().min(1).max(40).optional(),
  confirmReplaceCart: z.boolean().optional().default(false),
});

groupOrderRouter.get(
  "/:shareCode/poll",
  async (req: Request, res: Response) => {
    const result = await getGroupPollSummary(getShareCode(req));
    res.status(200).json(result);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const input = startPollSchema.parse(req.body ?? {});
    const result = await startGroupPoll(getShareCode(req), req.user, input);
    res.status(result.resumed ? 200 : 201).json(result);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/vote",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = votePollSchema.parse(req.body ?? {});
    const result = await voteGroupPoll(
      getShareCode(req),
      {
        user: req.user,
        participantToken: getParticipantToken(req),
      },
      input,
    );
    res.status(200).json(result);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/finalize",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const input = finalizePollSchema.parse(req.body ?? {});
    const result = await finalizeGroupPoll(getShareCode(req), req.user, input);
    res.status(200).json(result);
  },
);

groupOrderRouter.get(
  "/:shareCode/compatibility",
  async (req: Request, res: Response) => {
    const compatibility = await getGroupTasteCompatibility(getShareCode(req));
    res.status(200).json({ compatibility });
  },
);

const guidedPrefsSchema = z.object({
  preferredCuisines: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  preferredDiet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  preferredBudget: z.coerce.number().int().min(50).max(50000).optional(),
  preferredSpice: z.coerce.number().int().min(1).max(5).optional(),
  additionalNotes: z.string().trim().max(300).optional(),
  preferencesStep: z.coerce.number().int().min(1).max(5).optional(),
  complete: z.boolean().optional(),
});

const guidedSelectionSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.coerce.number().int().min(0).max(20),
});

const approveRecSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.coerce.number().int().min(1).max(20).optional(),
  approved: z.boolean(),
});

groupOrderRouter.get(
  "/:shareCode/poll/guided",
  optionalAuth,
  async (req: Request, res: Response) => {
    const state = await getGuidedPollState(getShareCode(req), {
      user: req.user,
      participantToken: getParticipantToken(req),
    });
    res.status(200).json(state);
  },
);

groupOrderRouter.put(
  "/:shareCode/poll/preferences",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = guidedPrefsSchema.parse(req.body ?? {});
    const state = await saveGuidedPreferences(
      getShareCode(req),
      { user: req.user, participantToken: getParticipantToken(req) },
      input,
    );
    res.status(200).json(state);
  },
);

groupOrderRouter.get(
  "/:shareCode/poll/dishes",
  optionalAuth,
  async (req: Request, res: Response) => {
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    const cuisine = typeof req.query.cuisine === "string" ? req.query.cuisine : undefined;
    const restaurantId =
      typeof req.query.restaurantId === "string" ? req.query.restaurantId : undefined;
    const diet =
      req.query.diet === "veg" ||
      req.query.diet === "jain" ||
      req.query.diet === "eggetarian" ||
      req.query.diet === "nonveg"
        ? req.query.diet
        : undefined;
    const result = await discoverGuidedPollDishes(
      getShareCode(req),
      { user: req.user, participantToken: getParticipantToken(req) },
      { q, cuisine, restaurantId, diet },
    );
    res.status(200).json(result);
  },
);

groupOrderRouter.put(
  "/:shareCode/poll/selections",
  optionalAuth,
  async (req: Request, res: Response) => {
    const input = guidedSelectionSchema.parse(req.body ?? {});
    const state = await upsertGuidedPollSelection(
      getShareCode(req),
      { user: req.user, participantToken: getParticipantToken(req) },
      input,
    );
    res.status(200).json(state);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/selections/complete",
  optionalAuth,
  async (req: Request, res: Response) => {
    const state = await markSelectionsComplete(
      getShareCode(req),
      { user: req.user, participantToken: getParticipantToken(req) },
      true,
    );
    res.status(200).json(state);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/analyze",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const state = await runGuidedPollAnalysis(getShareCode(req), req.user);
    res.status(200).json(state);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/recommendations/approve",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const input = approveRecSchema.parse(req.body ?? {});
    const state = await approveGuidedRecommendation(
      getShareCode(req),
      req.user,
      input,
    );
    res.status(200).json(state);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/reopen",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const state = await reopenGuidedPoll(getShareCode(req), req.user);
    res.status(200).json(state);
  },
);

groupOrderRouter.post(
  "/:shareCode/poll/add-to-cart",
  requireAuth,
  async (req: Request, res: Response) => {
    if (!req.user) throw unauthorized();
    const result = await addGuidedPollSelectionsToCart(
      getShareCode(req),
      req.user,
    );
    res.status(200).json(result);
  },
);
