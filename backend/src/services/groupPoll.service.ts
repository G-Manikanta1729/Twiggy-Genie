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
  if (participantToken) {
    const byToken = await prisma.groupParticipant.findFirst({
      where: { groupOrderId, participantToken },
    });
    if (byToken) return byToken;
  }
  if (user) {
    const byUser = await prisma.groupParticipant.findFirst({
      where: { groupOrderId, userId: user.id },
    });
    if (byUser) return byUser;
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

export async function startGroupPoll(
  shareCode: string,
  organizer: AuthenticatedUser,
  input: {
    title?: string;
    options?: Array<{
      label: string;
      cuisine?: string;
      restaurantId?: string;
      dietFocus?: DietType;
      maxBudget?: number;
      spiceLevel?: number;
    }>;
  },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { poll: true },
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
  if (group.poll) {
    throw new AppError(409, "POLL_EXISTS", "A dining poll already exists for this group.");
  }

  let optionRows = input.options ?? [];
  if (optionRows.length < 2) {
    // Derive real cuisine choices from open restaurants in organizer's city
    const openRests = await prisma.restaurant.findMany({
      where: {
        city: { equals: organizer.city, mode: "insensitive" },
        isOpen: true,
      },
      orderBy: { rating: "desc" },
      take: 15,
      select: { id: true, name: true, cuisine: true },
    });
    const seenCuisines = new Set<string>();
    optionRows = [];
    for (const r of openRests) {
      if (!seenCuisines.has(r.cuisine)) {
        seenCuisines.add(r.cuisine);
        optionRows.push({
          label: `${r.cuisine} (${r.name})`,
          cuisine: r.cuisine,
          restaurantId: r.id,
        });
      }
      if (optionRows.length >= 3) break;
    }
  }

  if (optionRows.length < 2) {
    throw badRequest("At least 2 poll options are required.");
  }

  await prisma.groupPoll.create({
    data: {
      groupOrderId: group.id,
      title: input.title?.trim() || "What should our group eat?",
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

  return getGroupPollSummary(shareCode);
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
