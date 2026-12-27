import crypto from "node:crypto";
import type { DietType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError, badRequest, forbidden, notFound, unauthorized } from "../lib/errors";
import type { AuthenticatedUser } from "../middleware/auth";
import { evaluateDishGuardrails } from "./guardrails.service";

async function resolveParticipant(
  groupOrderId: string,
  user?: AuthenticatedUser,
  participantToken?: string,
) {
  if (user) {
    const byUser = await prisma.groupParticipant.findFirst({
      where: { groupOrderId, userId: user.id },
    });
    if (byUser) return byUser;
  }
  if (participantToken) {
    const byToken = await prisma.groupParticipant.findFirst({
      where: { groupOrderId, participantToken },
    });
    if (
      byToken &&
      (!user || byToken.userId === null || byToken.userId === user.id)
    ) {
      return byToken;
    }
  }
  throw unauthorized("Join this group order first to participate in the poll.");
}

export async function getGroupPollSummary(shareCode: string) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      organizer: { select: { city: true, diet: true, allergens: true, budget: true } },
      participants: {
        orderBy: { joinedAt: "asc" },
        select: { id: true, displayName: true, isOrganizer: true },
      },
      poll: {
        include: {
          options: true,
          votes: {
            include: {
              participant: {
                select: { id: true, displayName: true, isOrganizer: true },
              },
            },
          },
        },
      },
    },
  });

  if (!group) throw notFound("Group order session not found");
  if (!group.poll) return { poll: null };

  const poll = group.poll;
  const totalParticipants = group.participants.length;
  const votedParticipantIds = new Set(poll.votes.map((v) => v.participantId));

  const optionSummaries = poll.options.map((opt) => {
    const optVotes = poll.votes.filter((v) => v.optionId === opt.id);
    return {
      id: opt.id,
      label: opt.label,
      cuisine: opt.cuisine,
      restaurantId: opt.restaurantId,
      dietFocus: opt.dietFocus,
      maxBudget: opt.maxBudget,
      spiceLevel: opt.spiceLevel,
      voteCount: optVotes.length,
      voters: optVotes.map((v) => v.participant.displayName),
    };
  });

  const sortedByVotes = [...optionSummaries].sort(
    (a, b) => b.voteCount - a.voteCount,
  );
  const topOption = sortedByVotes[0] ?? null;

  // Collective preference aggregation from actual votes + organizer safety
  const budgets = poll.votes
    .map((v) => v.preferredBudget)
    .filter((b): b is number => typeof b === "number");
  const spices = poll.votes
    .map((v) => v.preferredSpice)
    .filter((s): s is number => typeof s === "number");
  const diets = poll.votes
    .map((v) => v.preferredDiet)
    .filter((d): d is DietType => Boolean(d));

  const strictestDiet: DietType = diets.includes("jain")
    ? "jain"
    : diets.includes("veg")
      ? "veg"
      : diets.includes("eggetarian")
        ? "eggetarian"
        : group.organizer.diet;

  const targetBudget =
    budgets.length > 0 ? Math.min(...budgets) : group.organizer.budget;
  const avgSpice =
    spices.length > 0
      ? Math.round(spices.reduce((a, b) => a + b, 0) / spices.length)
      : null;

  // Sprout real DB-backed restaurant recommendations for the winning/voted preferences
  const targetCuisine = topOption?.cuisine ?? null;
  const candidateRestaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: group.organizer.city, mode: "insensitive" },
      isOpen: true,
      ...(targetCuisine
        ? { cuisine: { contains: targetCuisine, mode: "insensitive" } }
        : {}),
    },
    orderBy: { rating: "desc" },
    take: 8,
    include: {
      dishes: true,
    },
  });

  const recommendedRestaurants = candidateRestaurants
    .map((rest) => {
      const safeDishes = rest.dishes.filter(
        (d) =>
          evaluateDishGuardrails(d, {
            diet: strictestDiet,
            allergens: group.organizer.allergens,
            maxBudget: targetBudget,
          }).safe,
      );
      if (safeDishes.length === 0) return null;
      return {
        id: rest.id,
        name: rest.name,
        city: rest.city,
        cuisine: rest.cuisine,
        rating: rest.rating,
        safeDishesCount: safeDishes.length,
        minDishPrice: Math.min(...safeDishes.map((d) => d.price)),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .slice(0, 3);

  const sproutSummary =
    poll.votes.length === 0
      ? "Waiting for group votes. Once friends vote, Sprout will rank matching open restaurants."
      : topOption
        ? `Leading choice: ${topOption.label} (${topOption.voteCount}/${totalParticipants} votes). Collective filter: ${strictestDiet}, budget ≤ ₹${targetBudget}${avgSpice ? `, spice ~${avgSpice}/5` : ""}.`
        : "Poll active.";

  return {
    poll: {
      id: poll.id,
      title: poll.title,
      status: poll.status,
      winningOptionId: poll.winningOptionId,
      selectedRestaurantId: poll.selectedRestaurantId,
      totalParticipants,
      votedCount: votedParticipantIds.size,
      everyoneVoted:
        totalParticipants > 0 && votedParticipantIds.size >= totalParticipants,
      participantStatus: group.participants.map((p) => ({
        displayName: p.displayName,
        isOrganizer: p.isOrganizer,
        hasVoted: votedParticipantIds.has(p.id),
      })),
      options: optionSummaries,
      collectivePreferences: {
        diet: strictestDiet,
        maxBudget: targetBudget,
        avgSpice,
      },
      recommendedRestaurants,
      sproutSummary,
    },
  };
}

type PollOptionInput = {
  label: string;
  cuisine?: string;
  restaurantId?: string;
  dietFocus?: DietType;
  maxBudget?: number;
  spiceLevel?: number;
};

async function buildDefaultPollOptions(
  organizerCity: string,
  groupRestaurant: { id: string; name: string; cuisine: string },
  existingLabels: Set<string> = new Set(),
): Promise<PollOptionInput[]> {
  const openRests = await prisma.restaurant.findMany({
    where: {
      city: { equals: organizerCity, mode: "insensitive" },
      isOpen: true,
    },
    orderBy: { rating: "desc" },
    take: 15,
    select: { id: true, name: true, cuisine: true },
  });

  const options: PollOptionInput[] = [];
  const seenCuisines = new Set<string>();
  const seenRestaurants = new Set<string>();

  for (const r of openRests) {
    const label = `${r.cuisine} (${r.name})`;
    if (!seenCuisines.has(r.cuisine) && !existingLabels.has(label)) {
      seenCuisines.add(r.cuisine);
      seenRestaurants.add(r.id);
      existingLabels.add(label);
      options.push({
        label,
        cuisine: r.cuisine,
        restaurantId: r.id,
      });
    }
    if (options.length >= 3) break;
  }

  // Fallback: ensure at least 2 valid options even if city only has one cuisine
  if (options.length + existingLabels.size < 2) {
    const pool = [groupRestaurant, ...openRests];
    for (const r of pool) {
      const label = `${r.cuisine} (${r.name})`;
      if (!seenRestaurants.has(r.id) && !existingLabels.has(label)) {
        seenRestaurants.add(r.id);
        existingLabels.add(label);
        options.push({
          label,
          cuisine: r.cuisine,
          restaurantId: r.id,
        });
      }
      if (options.length + existingLabels.size >= 3) break;
    }
  }

  return options;
}

export async function startGroupPoll(
  shareCode: string,
  organizer: AuthenticatedUser,
  input: {
    title?: string;
    options?: PollOptionInput[];
  },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      restaurant: { select: { id: true, name: true, cuisine: true } },
      participants: true,
      poll: {
        include: {
          options: true,
        },
      },
    },
  });

  if (!group) throw notFound("Group order session not found");
  if (group.organizerId !== organizer.id) {
    throw forbidden("Only the group organizer can start a dining poll.");
  }
  if (group.status !== "OPEN") {
    throw new AppError(
      409,
      "INVALID_GROUP_STATE",
      `Cannot start poll when group order is ${group.status}.`,
    );
  }

  const ensureOrganizerParticipant = async () => {
    const hasOrgParticipant = group.participants.some(
      (p) => p.isOrganizer && p.userId === organizer.id,
    );
    if (!hasOrgParticipant) {
      await prisma.groupParticipant.create({
        data: {
          groupOrderId: group.id,
          userId: organizer.id,
          displayName: organizer.name,
          participantToken: crypto.randomBytes(18).toString("base64url"),
          isOrganizer: true,
        },
      });
    }
  };

  // Existing poll handling: resume active poll safely, repair incomplete metadata without wiping data
  if (group.poll) {
    if (group.poll.status === "FINALIZED" || group.poll.status === "CLOSED") {
      throw new AppError(
        409,
        "POLL_ALREADY_FINALIZED",
        "This dining poll is already finalized. Use Reopen Poll if you want to make changes.",
      );
    }

    await ensureOrganizerParticipant();

    const existingLabels = new Set(group.poll.options.map((o) => o.label));
    const missingOptions =
      group.poll.options.length < 2
        ? await buildDefaultPollOptions(
            organizer.city,
            group.restaurant,
            existingLabels,
          )
        : [];

    if (
      missingOptions.length > 0 ||
      !group.poll.selectedRestaurantId ||
      !group.poll.selectedCuisine
    ) {
      await prisma.groupPoll.update({
        where: { id: group.poll.id },
        data: {
          ...(group.poll.selectedRestaurantId
            ? {}
            : { selectedRestaurantId: group.restaurantId }),
          ...(group.poll.selectedCuisine
            ? {}
            : { selectedCuisine: group.restaurant.cuisine }),
          ...(missingOptions.length > 0
            ? {
                options: {
                  create: missingOptions.map((o) => ({
                    label: o.label.trim(),
                    cuisine: o.cuisine ?? null,
                    restaurantId: o.restaurantId ?? null,
                    dietFocus: o.dietFocus ?? null,
                    maxBudget: o.maxBudget ?? null,
                    spiceLevel: o.spiceLevel ?? null,
                  })),
                },
              }
            : {}),
        },
      });
    }

    const summary = await getGroupPollSummary(shareCode);
    return { ...summary, resumed: true };
  }

  let optionRows = input.options ?? [];
  if (optionRows.length < 2) {
    optionRows = await buildDefaultPollOptions(organizer.city, group.restaurant);
  }

  if (optionRows.length < 2) {
    throw badRequest("At least 2 poll options are required.");
  }

  await ensureOrganizerParticipant();

  try {
    await prisma.groupPoll.create({
      data: {
        groupOrderId: group.id,
        title: input.title?.trim() || "What should our group eat?",
        selectedRestaurantId: group.restaurantId,
        selectedCuisine: group.restaurant.cuisine,
        options: {
          create: optionRows.map((o) => ({
            label: o.label.trim(),
            cuisine: o.cuisine ?? null,
            restaurantId: o.restaurantId ?? null,
            dietFocus: o.dietFocus ?? null,
            maxBudget: o.maxBudget ?? null,
            spiceLevel: o.spiceLevel ?? null,
          })),
        },
      },
    });
  } catch (err) {
    const isUniqueConflict =
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: string }).code === "P2002";
    if (!isUniqueConflict) throw err;

    const summary = await getGroupPollSummary(shareCode);
    return { ...summary, resumed: true };
  }

  const summary = await getGroupPollSummary(shareCode);
  return { ...summary, resumed: false };
}

export async function voteGroupPoll(
  shareCode: string,
  auth: { user?: AuthenticatedUser; participantToken?: string },
  input: {
    optionId: string;
    preferredCuisine?: string;
    preferredDiet?: DietType;
    preferredBudget?: number;
    preferredSpice?: number;
  },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      poll: { include: { options: true } },
    },
  });

  if (!group) throw notFound("Group order session not found");
  if (!group.poll) throw notFound("No dining poll started for this group.");
  if (group.poll.status !== "OPEN") {
    throw new AppError(409, "POLL_CLOSED", "This dining poll is no longer open.");
  }

  const participant = await resolveParticipant(
    group.id,
    auth.user,
    auth.participantToken,
  );

  const validOption = group.poll.options.find((o) => o.id === input.optionId);
  if (!validOption) {
    throw badRequest("Selected poll option does not belong to this poll.");
  }

  await prisma.groupPollVote.upsert({
    where: {
      pollId_participantId: {
        pollId: group.poll.id,
        participantId: participant.id,
      },
    },
    create: {
      pollId: group.poll.id,
      optionId: validOption.id,
      participantId: participant.id,
      preferredCuisine: input.preferredCuisine ?? validOption.cuisine ?? null,
      preferredDiet: input.preferredDiet ?? null,
      preferredBudget: input.preferredBudget ?? null,
      preferredSpice: input.preferredSpice ?? null,
    },
    update: {
      optionId: validOption.id,
      preferredCuisine: input.preferredCuisine ?? validOption.cuisine ?? null,
      preferredDiet: input.preferredDiet ?? null,
      preferredBudget: input.preferredBudget ?? null,
      preferredSpice: input.preferredSpice ?? null,
    },
  });

  return getGroupPollSummary(shareCode);
}

export async function finalizeGroupPoll(
  shareCode: string,
  organizer: AuthenticatedUser,
  input: { restaurantId?: string; confirmReplaceCart?: boolean },
) {
  await prisma.$transaction(async (tx) => {
    const group = await tx.groupOrder.findUnique({
      where: { shareCode },
      include: {
        items: true,
        poll: {
          include: {
            options: true,
            votes: true,
          },
        },
      },
    });

    if (!group) throw notFound("Group order session not found");
    if (group.organizerId !== organizer.id) {
      throw forbidden("Only the group organizer can finalize the poll.");
    }
    if (!group.poll) throw notFound("No dining poll found.");
    if (group.poll.status === "FINALIZED") {
      throw new AppError(409, "POLL_ALREADY_FINALIZED", "Poll is already finalized.");
    }

    // Determine winning option
    const voteCounts = new Map<string, number>();
    for (const v of group.poll.votes) {
      voteCounts.set(v.optionId, (voteCounts.get(v.optionId) ?? 0) + 1);
    }
    const sorted = [...group.poll.options].sort(
      (a, b) => (voteCounts.get(b.id) ?? 0) - (voteCounts.get(a.id) ?? 0),
    );
    const winningOption = sorted[0];

    const targetRestaurantId =
      input.restaurantId ?? winningOption?.restaurantId ?? group.restaurantId;

    const restaurant = await tx.restaurant.findUnique({
      where: { id: targetRestaurantId },
    });
    if (!restaurant || !restaurant.isOpen) {
      throw badRequest("Selected restaurant is unavailable or closed.");
    }

    if (
      targetRestaurantId !== group.restaurantId &&
      group.items.length > 0 &&
      input.confirmReplaceCart !== true
    ) {
      throw new AppError(
        409,
        "CART_REPLACE_CONFIRMATION_REQUIRED",
        "Changing the group restaurant will clear existing group cart items. Confirm to proceed.",
      );
    }

    if (targetRestaurantId !== group.restaurantId && group.items.length > 0) {
      await tx.groupOrderItem.deleteMany({ where: { groupOrderId: group.id } });
    }

    await tx.groupOrder.update({
      where: { id: group.id },
      data: { restaurantId: targetRestaurantId },
    });

    await tx.groupPoll.update({
      where: { id: group.poll.id },
      data: {
        status: "FINALIZED",
        winningOptionId: winningOption?.id ?? null,
        selectedRestaurantId: targetRestaurantId,
        selectedCuisine: restaurant.cuisine,
        finalizedByName: organizer.name,
        finalizedAt: new Date(),
      },
    });
  });

  return getGroupPollSummary(shareCode);
}
