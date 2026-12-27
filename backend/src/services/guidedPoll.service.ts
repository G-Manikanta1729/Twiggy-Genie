import type { DietType } from "@prisma/client";
import Groq from "groq-sdk";
import { env } from "../config/env";
import {
  AppError,
  badRequest,
  forbidden,
  notFound,
  unauthorized,
} from "../lib/errors";
import { prisma } from "../lib/prisma";
import type { AuthenticatedUser } from "../middleware/auth";
import { evaluateDishGuardrails } from "./guardrails.service";
import { getGroupOrderSummary } from "./groupOrder.service";

async function resolvePollParticipant(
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
  return null;
}

function deriveParticipantStatus(state?: {
  preferencesCompleted: boolean;
  selectionsCompleted: boolean;
  preferredCuisines: string[];
  preferredDiet: DietType | null;
  preferredBudget: number | null;
  preferredSpice: number | null;
} | null, selectionCount = 0) {
  const prefStatus: "Not Started" | "In Progress" | "Completed" = state?.preferencesCompleted
    ? "Completed"
    : state &&
        (state.preferredCuisines.length > 0 ||
          state.preferredDiet !== null ||
          state.preferredBudget !== null ||
          state.preferredSpice !== null)
      ? "In Progress"
      : "Not Started";

  const selStatus: "Not Started" | "In Progress" | "Completed" = state?.selectionsCompleted
    ? "Completed"
    : selectionCount > 0
      ? "In Progress"
      : "Not Started";

  const overallStatus: "Not Started" | "In Progress" | "Completed" =
    prefStatus === "Completed" && selStatus === "Completed"
      ? "Completed"
      : prefStatus === "Not Started" && selStatus === "Not Started"
        ? "Not Started"
        : "In Progress";

  return { prefStatus, selStatus, overallStatus };
}

export async function getGuidedPollState(
  shareCode: string,
  auth: { user?: AuthenticatedUser; participantToken?: string },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      organizer: { select: { id: true, name: true, city: true, diet: true, allergens: true, budget: true } },
      restaurant: { select: { id: true, name: true, cuisine: true, city: true, isOpen: true } },
      participants: {
        orderBy: { joinedAt: "asc" },
        select: { id: true, userId: true, displayName: true, isOrganizer: true },
      },
      poll: {
        include: {
          participantStates: true,
          selections: {
            include: {
              dish: {
                include: {
                  restaurant: { select: { id: true, name: true, cuisine: true, isOpen: true } },
                },
              },
              participant: { select: { id: true, displayName: true, isOrganizer: true } },
            },
          },
        },
      },
    },
  });

  if (!group) throw notFound("Group order session not found");

  const caller = await resolvePollParticipant(
    group.id,
    auth.user,
    auth.participantToken,
  );
  if (!caller) {
    throw unauthorized("Join this group order first to view the group poll.");
  }

  const poll = group.poll;
  if (!poll) {
    return {
      poll: null,
      caller: {
        participantId: caller.id,
        displayName: caller.displayName,
        isOrganizer: caller.isOrganizer,
      },
      members: group.participants.map((p) => ({
        participantId: p.id,
        displayName: p.displayName,
        isOrganizer: p.isOrganizer,
        preferencesStatus: "Not Started" as const,
        selectionStatus: "Not Started" as const,
        overallStatus: "Not Started" as const,
        selectionCount: 0,
      })),
    };
  }

  const stateMap = new Map(poll.participantStates.map((s) => [s.participantId, s]));
  const participantSelections = poll.selections.filter((s) => !s.isRecommendation);
  const approvedRecs = poll.selections.filter(
    (s) => s.isRecommendation && s.organizerApproved,
  );

  const members = group.participants.map((p) => {
    const st = stateMap.get(p.id) ?? null;
    const pSelCount = participantSelections
      .filter((s) => s.participantId === p.id)
      .reduce((sum, s) => sum + s.quantity, 0);
    const derived = deriveParticipantStatus(st, pSelCount);
    return {
      participantId: p.id,
      displayName: p.displayName,
      isOrganizer: p.isOrganizer,
      preferencesStatus: derived.prefStatus,
      selectionStatus: derived.selStatus,
      overallStatus: derived.overallStatus,
      selectionCount: pSelCount,
    };
  });

  const callerState = stateMap.get(caller.id) ?? null;
  const formatSelection = (s: (typeof poll.selections)[number]) => ({
    id: s.id,
    participantId: s.participantId,
    participantName: s.participant.displayName,
    dishId: s.dishId,
    dishName: s.dish.name,
    restaurantId: s.dish.restaurant.id,
    restaurantName: s.dish.restaurant.name,
    cuisine: s.dish.restaurant.cuisine,
    restaurantOpen: s.dish.restaurant.isOpen,
    vegType: s.dish.vegType,
    spiceLevel: s.dish.spiceLevel,
    allergens: s.dish.allergens,
    unitPrice: s.dish.price,
    quantity: s.quantity,
    lineTotal: s.dish.price * s.quantity,
    isRecommendation: s.isRecommendation,
    organizerApproved: s.organizerApproved,
    addedToCart: s.addedToCart,
  });

  const mySelections = participantSelections
    .filter((s) => s.participantId === caller.id)
    .map(formatSelection);
  const otherSelections = participantSelections
    .filter((s) => s.participantId !== caller.id)
    .map(formatSelection);
  const approvedRecommendations = approvedRecs.map(formatSelection);

  const allSelectedItems = [...mySelections, ...otherSelections, ...approvedRecommendations];
  const estimatedGroupTotal = allSelectedItems.reduce(
    (sum, s) => sum + s.lineTotal,
    0,
  );

  // Budget evaluation across participants who entered budgets + organizer budget
  const knownBudgets = poll.participantStates
    .map((st) => st.preferredBudget)
    .filter((b): b is number => typeof b === "number");
  const totalKnownGroupBudget =
    knownBudgets.length > 0
      ? knownBudgets.reduce((a, b) => a + b, 0)
      : group.organizer.budget;
  const budgetStatus: "Within Budget" | "Budget Exceeded" | "Budget Information Incomplete" =
    knownBudgets.length < group.participants.length
      ? estimatedGroupTotal > totalKnownGroupBudget
        ? "Budget Exceeded"
        : "Budget Information Incomplete"
      : estimatedGroupTotal <= totalKnownGroupBudget
        ? "Within Budget"
        : "Budget Exceeded";

  const hasPendingCartAdditions = allSelectedItems.some((s) => !s.addedToCart);

  return {
    poll: {
      id: poll.id,
      title: poll.title,
      status: poll.status,
      selectedRestaurantId: poll.selectedRestaurantId ?? group.restaurant.id,
      selectedRestaurantName: group.restaurant.name,
      selectedCuisine: poll.selectedCuisine ?? group.restaurant.cuisine,
      finalizedByName: poll.finalizedByName ?? group.organizer.name,
      finalizedAt: poll.finalizedAt?.toISOString() ?? null,
      analysisSummary: poll.analysisSummary,
      estimatedGroupTotal,
      totalKnownGroupBudget,
      budgetStatus,
      hasPendingCartAdditions,
      allSelectionsAddedToCart:
        allSelectedItems.length > 0 && !hasPendingCartAdditions,
    },
    caller: {
      participantId: caller.id,
      displayName: caller.displayName,
      isOrganizer: caller.isOrganizer,
    },
    myPreferences: callerState
      ? {
          preferredCuisines: callerState.preferredCuisines,
          preferredDiet: callerState.preferredDiet,
          preferredBudget: callerState.preferredBudget,
          preferredSpice: callerState.preferredSpice,
          additionalNotes: callerState.additionalNotes,
          preferencesStep: callerState.preferencesStep,
          preferencesCompleted: callerState.preferencesCompleted,
          selectionsCompleted: callerState.selectionsCompleted,
        }
      : null,
    members,
    mySelections,
    mySelectionTotal: mySelections.reduce((sum, s) => sum + s.lineTotal, 0),
    otherSelections,
    approvedRecommendations,
  };
}

export async function saveGuidedPreferences(
  shareCode: string,
  auth: { user?: AuthenticatedUser; participantToken?: string },
  input: {
    preferredCuisines?: string[];
    preferredDiet?: DietType;
    preferredBudget?: number;
    preferredSpice?: number;
    additionalNotes?: string;
    preferencesStep?: number;
    complete?: boolean;
  },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { poll: true },
  });
  if (!group) throw notFound("Group order session not found");
  if (!group.poll) throw notFound("Group poll has not been started yet.");
  if (group.poll.status !== "OPEN") {
    throw new AppError(409, "POLL_CLOSED", "Poll is finalized or closed.");
  }

  const caller = await resolvePollParticipant(
    group.id,
    auth.user,
    auth.participantToken,
  );
  if (!caller) {
    throw unauthorized("Join this group order first to submit preferences.");
  }

  const existing = await prisma.groupPollParticipantState.findUnique({
    where: {
      pollId_participantId: {
        pollId: group.poll.id,
        participantId: caller.id,
      },
    },
  });

  const nextCuisines =
    input.preferredCuisines ?? existing?.preferredCuisines ?? [];
  const nextDiet = input.preferredDiet ?? existing?.preferredDiet ?? null;
  const nextBudget =
    input.preferredBudget ?? existing?.preferredBudget ?? null;
  const nextSpice = input.preferredSpice ?? existing?.preferredSpice ?? null;

  if (input.complete) {
    if (
      nextCuisines.length === 0 ||
      !nextDiet ||
      !nextBudget ||
      !nextSpice
    ) {
      throw badRequest(
        "Complete cuisine, dietary preference, budget, and spice level before finishing preferences.",
      );
    }
  }

  await prisma.groupPollParticipantState.upsert({
    where: {
      pollId_participantId: {
        pollId: group.poll.id,
        participantId: caller.id,
      },
    },
    create: {
      pollId: group.poll.id,
      participantId: caller.id,
      preferredCuisines: nextCuisines,
      preferredDiet: nextDiet,
      preferredBudget: nextBudget,
      preferredSpice: nextSpice,
      additionalNotes: input.additionalNotes ?? null,
      preferencesStep: input.preferencesStep ?? 1,
      preferencesCompleted: Boolean(input.complete),
    },
    update: {
      preferredCuisines: nextCuisines,
      preferredDiet: nextDiet,
      preferredBudget: nextBudget,
      preferredSpice: nextSpice,
      ...(input.additionalNotes !== undefined
        ? { additionalNotes: input.additionalNotes }
        : {}),
      ...(input.preferencesStep !== undefined
        ? { preferencesStep: input.preferencesStep }
        : {}),
      ...(input.complete !== undefined
        ? { preferencesCompleted: input.complete }
        : {}),
    },
  });

  return getGuidedPollState(shareCode, auth);
}

export async function discoverGuidedPollDishes(
  shareCode: string,
  auth: { user?: AuthenticatedUser; participantToken?: string },
  query: {
    q?: string;
    cuisine?: string;
    restaurantId?: string;
    diet?: DietType;
  },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      organizer: { select: { city: true, diet: true, allergens: true } },
      poll: { include: { participantStates: true } },
    },
  });
  if (!group) throw notFound("Group order session not found");

  const caller = await resolvePollParticipant(
    group.id,
    auth.user,
    auth.participantToken,
  );
  if (!caller) {
    throw unauthorized("Join this group order first to browse poll dishes.");
  }

  const callerState = group.poll?.participantStates.find(
    (s) => s.participantId === caller.id,
  );

  // Enforce strictest dietary & allergen guardrails on the server
  const effectiveDiet: DietType =
    query.diet ??
    callerState?.preferredDiet ??
    auth.user?.diet ??
    group.organizer.diet;
  const effectiveAllergens = Array.from(
    new Set([...group.organizer.allergens, ...(auth.user?.allergens ?? [])]),
  );

  const dishes = await prisma.dish.findMany({
    where: {
      restaurant: {
        city: { equals: group.organizer.city, mode: "insensitive" },
        isOpen: true,
        ...(query.restaurantId ? { id: query.restaurantId } : {}),
        ...(query.cuisine
          ? { cuisine: { equals: query.cuisine, mode: "insensitive" } }
          : {}),
      },
      ...(query.q
        ? { name: { contains: query.q.trim(), mode: "insensitive" } }
        : {}),
    },
    include: {
      restaurant: {
        select: { id: true, name: true, cuisine: true, city: true, isOpen: true },
      },
    },
    orderBy: { rating: "desc" },
    take: 60,
  });

  const safeDishes = dishes
    .filter(
      (d) =>
        evaluateDishGuardrails(d, {
          diet: effectiveDiet,
          allergens: effectiveAllergens,
        }).safe,
    )
    .map((d) => ({
      id: d.id,
      name: d.name,
      price: d.price,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens,
      rating: d.rating,
      restaurantId: d.restaurant.id,
      restaurantName: d.restaurant.name,
      cuisine: d.restaurant.cuisine,
    }));

  return {
    items: safeDishes,
    appliedDiet: effectiveDiet,
  };
}

export async function upsertGuidedPollSelection(
  shareCode: string,
  auth: { user?: AuthenticatedUser; participantToken?: string },
  input: { dishId: string; quantity: number },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      organizer: { select: { diet: true, allergens: true } },
      poll: { include: { participantStates: true } },
    },
  });
  if (!group) throw notFound("Group order session not found");
  if (!group.poll) throw notFound("Group poll has not been started yet.");
  if (group.poll.status !== "OPEN") {
    throw new AppError(409, "POLL_CLOSED", "Poll is finalized or closed.");
  }

  const caller = await resolvePollParticipant(
    group.id,
    auth.user,
    auth.participantToken,
  );
  if (!caller) {
    throw unauthorized("Join this group order first to select dishes.");
  }

  if (input.quantity === 0) {
    await prisma.groupPollSelection.deleteMany({
      where: {
        pollId: group.poll.id,
        participantId: caller.id,
        dishId: input.dishId,
        isRecommendation: false,
      },
    });
    return getGuidedPollState(shareCode, auth);
  }

  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish || !dish.restaurant.isOpen) {
    throw badRequest("Selected dish or restaurant is currently unavailable.");
  }

  const callerState = group.poll.participantStates.find(
    (s) => s.participantId === caller.id,
  );
  const dietToCheck: DietType =
    callerState?.preferredDiet ?? auth.user?.diet ?? group.organizer.diet;
  const allergensToCheck = Array.from(
    new Set([...group.organizer.allergens, ...(auth.user?.allergens ?? [])]),
  );

  const safety = evaluateDishGuardrails(dish, {
    diet: dietToCheck,
    allergens: allergensToCheck,
  });
  if (!safety.safe) {
    throw new AppError(
      400,
      "GUARDRAIL_VIOLATION",
      `Cannot select ${dish.name}: ${safety.reasons.join(", ")}`,
    );
  }

  await prisma.groupPollSelection.upsert({
    where: {
      pollId_participantId_dishId_isRecommendation: {
        pollId: group.poll.id,
        participantId: caller.id,
        dishId: dish.id,
        isRecommendation: false,
      },
    },
    create: {
      pollId: group.poll.id,
      participantId: caller.id,
      dishId: dish.id,
      quantity: input.quantity,
      isRecommendation: false,
      organizerApproved: false,
      addedToCart: false,
    },
    update: {
      quantity: input.quantity,
    },
  });

  return getGuidedPollState(shareCode, auth);
}

export async function markSelectionsComplete(
  shareCode: string,
  auth: { user?: AuthenticatedUser; participantToken?: string },
  completed = true,
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { poll: true },
  });
  if (!group || !group.poll) throw notFound("Group poll not found");
  if (group.poll.status !== "OPEN") {
    throw new AppError(409, "POLL_CLOSED", "Poll is finalized or closed.");
  }

  const caller = await resolvePollParticipant(
    group.id,
    auth.user,
    auth.participantToken,
  );
  if (!caller) {
    throw unauthorized("Join this group order first.");
  }

  const count = await prisma.groupPollSelection.count({
    where: {
      pollId: group.poll.id,
      participantId: caller.id,
      isRecommendation: false,
    },
  });
  if (completed && count === 0) {
    throw badRequest("Select at least one dish before marking selections complete.");
  }

  await prisma.groupPollParticipantState.upsert({
    where: {
      pollId_participantId: {
        pollId: group.poll.id,
        participantId: caller.id,
      },
    },
    create: {
      pollId: group.poll.id,
      participantId: caller.id,
      selectionsCompleted: completed,
    },
    update: {
      selectionsCompleted: completed,
    },
  });

  return getGuidedPollState(shareCode, auth);
}

export async function runGuidedPollAnalysis(
  shareCode: string,
  organizer: AuthenticatedUser,
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      organizer: true,
      restaurant: true,
      participants: true,
      poll: {
        include: {
          participantStates: true,
          selections: {
            include: {
              dish: { include: { restaurant: true } },
            },
          },
        },
      },
    },
  });
  if (!group) throw notFound("Group order session not found");
  if (group.organizerId !== organizer.id) {
    throw forbidden("Only the group organizer can run Sprout group analysis.");
  }
  if (!group.poll) throw notFound("Group poll has not been started yet.");

  const poll = group.poll;
  const cuisineCounts = new Map<string, number>();
  const budgets: number[] = [];
  const spices: number[] = [];
  const diets: DietType[] = [organizer.diet];

  for (const st of poll.participantStates) {
    for (const c of st.preferredCuisines) {
      cuisineCounts.set(c, (cuisineCounts.get(c) ?? 0) + 1);
    }
    if (typeof st.preferredBudget === "number") budgets.push(st.preferredBudget);
    if (typeof st.preferredSpice === "number") spices.push(st.preferredSpice);
    if (st.preferredDiet) diets.push(st.preferredDiet);
  }

  const strictestDiet: DietType = diets.includes("jain")
    ? "jain"
    : diets.includes("veg")
      ? "veg"
      : diets.includes("eggetarian")
        ? "eggetarian"
        : "nonveg";
  const maxGroupDishBudget =
    budgets.length > 0 ? Math.min(...budgets) : organizer.budget;
  const avgSpice =
    spices.length > 0
      ? Number((spices.reduce((a, b) => a + b, 0) / spices.length).toFixed(1))
      : null;

  const mostPreferredCuisines = Array.from(cuisineCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cuisine, count]) => ({ cuisine, count }));

  const participantSelections = poll.selections.filter((s) => !s.isRecommendation);
  const dishPopularity = new Map<
    string,
    { dishId: string; name: string; restaurantName: string; totalQty: number; price: number }
  >();
  let estimatedGroupTotal = 0;

  for (const s of participantSelections) {
    estimatedGroupTotal += s.dish.price * s.quantity;
    const prev = dishPopularity.get(s.dishId);
    if (prev) {
      prev.totalQty += s.quantity;
    } else {
      dishPopularity.set(s.dishId, {
        dishId: s.dishId,
        name: s.dish.name,
        restaurantName: s.dish.restaurant.name,
        totalQty: s.quantity,
        price: s.dish.price,
      });
    }
  }

  const popularDishes = Array.from(dishPopularity.values())
    .sort((a, b) => b.totalQty - a.totalQty)
    .slice(0, 5);

  const openRestaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: organizer.city, mode: "insensitive" },
      isOpen: true,
    },
    include: { dishes: true },
    orderBy: { rating: "desc" },
    take: 20,
  });

  const selectedIds = new Set(participantSelections.map((s) => s.dishId));
  const compatibleRestaurants: Array<{
    restaurantId: string;
    name: string;
    cuisine: string;
    rating: number;
    safeDishesCount: number;
  }> = [];
  const recommendedDishes: Array<{
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    vegType: string;
    spiceLevel: number;
    explanation: string;
  }> = [];

  for (const rest of openRestaurants) {
    const safeDishes = rest.dishes.filter(
      (d) =>
        evaluateDishGuardrails(d, {
          diet: strictestDiet,
          allergens: organizer.allergens,
          maxBudget: maxGroupDishBudget,
        }).safe,
    );
    if (safeDishes.length === 0) continue;
    compatibleRestaurants.push({
      restaurantId: rest.id,
      name: rest.name,
      cuisine: rest.cuisine,
      rating: rest.rating,
      safeDishesCount: safeDishes.length,
    });

    for (const d of safeDishes) {
      if (selectedIds.has(d.id)) continue;
      if (recommendedDishes.length >= 4) break;
      recommendedDishes.push({
        dishId: d.id,
        name: d.name,
        restaurantId: rest.id,
        restaurantName: rest.name,
        cuisine: rest.cuisine,
        price: d.price,
        vegType: d.vegType,
        spiceLevel: d.spiceLevel,
        explanation: `Matches ${strictestDiet} diet, ≤ ₹${maxGroupDishBudget}, open at ${rest.name} (★${rest.rating.toFixed(1)}).`,
      });
    }
  }

  let sproutNarrative = `Group diet compatibility: ${strictestDiet}. Estimated group total from ${participantSelections.length} selection(s): ₹${estimatedGroupTotal}. Top compatible kitchen: ${compatibleRestaurants[0]?.name ?? group.restaurant.name}.`;
  let aiWarning: string | null = null;

  if (env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length > 10) {
    try {
      const groq = new Groq({ apiKey: env.GROQ_API_KEY });
      const completion = await groq.chat.completions.create({
        model: env.GROQ_MODEL,
        temperature: 0.2,
        max_tokens: 180,
        messages: [
          {
            role: "system",
            content:
              "You are Sprout, Twiggy Genie's AI dining companion. Summarize the verified group dining analysis in 2 concise, friendly sentences using ONLY the provided JSON facts. Never invent prices, ingredients, or discounts.",
          },
          {
            role: "user",
            content: JSON.stringify({
              strictestDiet,
              allergens: organizer.allergens,
              mostPreferredCuisines,
              estimatedGroupTotal,
              topRestaurants: compatibleRestaurants.slice(0, 3),
            }),
          },
        ],
      });
      const text = completion.choices[0]?.message?.content?.trim();
      if (text) sproutNarrative = text;
    } catch {
      aiWarning =
        "Sprout AI narrative was unavailable (quota or network); showing verified structured backend analysis.";
    }
  }

  const analysisSummary = {
    generatedAt: new Date().toISOString(),
    strictestDiet,
    enforcedAllergens: organizer.allergens,
    maxIndividualBudget: maxGroupDishBudget,
    avgSpicePreference: avgSpice,
    mostPreferredCuisines,
    compatibleRestaurants: compatibleRestaurants.slice(0, 5),
    popularDishes,
    recommendedDishes,
    estimatedGroupTotal,
    sproutNarrative,
    aiWarning,
    uncertaintyNote:
      "Full ingredient lists are unavailable in the catalogue; all recommendations strictly enforce recorded allergens and dietary rules.",
  };

  await prisma.groupPoll.update({
    where: { id: poll.id },
    data: { analysisSummary },
  });

  return getGuidedPollState(shareCode, { user: organizer });
}

export async function approveGuidedRecommendation(
  shareCode: string,
  organizer: AuthenticatedUser,
  input: { dishId: string; quantity?: number; approved: boolean },
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: {
      participants: true,
      poll: true,
    },
  });
  if (!group) throw notFound("Group order session not found");
  if (group.organizerId !== organizer.id) {
    throw forbidden("Only the organizer can approve Sprout recommendations.");
  }
  if (!group.poll) throw notFound("Group poll not found");
  if (group.poll.status !== "OPEN") {
    throw new AppError(409, "POLL_CLOSED", "Reopen the poll to modify approved recommendations.");
  }

  const orgParticipant = group.participants.find((p) => p.isOrganizer);
  if (!orgParticipant) throw notFound("Organizer participant record not found");

  if (!input.approved) {
    await prisma.groupPollSelection.deleteMany({
      where: {
        pollId: group.poll.id,
        participantId: orgParticipant.id,
        dishId: input.dishId,
        isRecommendation: true,
      },
    });
    return getGuidedPollState(shareCode, { user: organizer });
  }

  const dish = await prisma.dish.findUnique({
    where: { id: input.dishId },
    include: { restaurant: true },
  });
  if (!dish || !dish.restaurant.isOpen) {
    throw badRequest("Recommended dish or restaurant is unavailable.");
  }

  const safety = evaluateDishGuardrails(dish, {
    diet: organizer.diet,
    allergens: organizer.allergens,
  });
  if (!safety.safe) {
    throw new AppError(
      400,
      "GUARDRAIL_VIOLATION",
      `Cannot approve ${dish.name}: ${safety.reasons.join(", ")}`,
    );
  }

  await prisma.groupPollSelection.upsert({
    where: {
      pollId_participantId_dishId_isRecommendation: {
        pollId: group.poll.id,
        participantId: orgParticipant.id,
        dishId: dish.id,
        isRecommendation: true,
      },
    },
    create: {
      pollId: group.poll.id,
      participantId: orgParticipant.id,
      dishId: dish.id,
      quantity: input.quantity ?? 1,
      isRecommendation: true,
      organizerApproved: true,
      addedToCart: false,
    },
    update: {
      quantity: input.quantity ?? 1,
      organizerApproved: true,
    },
  });

  return getGuidedPollState(shareCode, { user: organizer });
}

export async function reopenGuidedPoll(
  shareCode: string,
  organizer: AuthenticatedUser,
) {
  const group = await prisma.groupOrder.findUnique({
    where: { shareCode },
    include: { poll: true },
  });
  if (!group) throw notFound("Group order session not found");
  if (group.organizerId !== organizer.id) {
    throw forbidden("Only the organizer can reopen the poll.");
  }
  if (!group.poll) throw notFound("Group poll not found");
  if (group.status === "CHECKED_OUT") {
    throw new AppError(409, "GROUP_ALREADY_CHECKED_OUT", "Group order is already placed.");
  }

  await prisma.groupPoll.update({
    where: { id: group.poll.id },
    data: {
      status: "OPEN",
      finalizedAt: null,
    },
  });

  return getGuidedPollState(shareCode, { user: organizer });
}

export async function addGuidedPollSelectionsToCart(
  shareCode: string,
  organizer: AuthenticatedUser,
) {
  const result = await prisma.$transaction(async (tx) => {
    const group = await tx.groupOrder.findUnique({
      where: { shareCode },
      include: {
        organizer: true,
        restaurant: true,
        poll: {
          include: {
            selections: {
              include: { dish: { include: { restaurant: true } } },
            },
          },
        },
      },
    });

    if (!group) throw notFound("Group order session not found");
    if (group.organizerId !== organizer.id) {
      throw forbidden("Only the organizer can add poll selections to the shared cart.");
    }
    if (!group.poll) throw notFound("Group poll not found");
    if (group.poll.status !== "FINALIZED") {
      throw new AppError(
        409,
        "POLL_NOT_FINALIZED",
        "Finalize the group dining decision before adding selections to the shared cart.",
      );
    }
    if (group.status !== "OPEN") {
      throw new AppError(
        409,
        "GROUP_NOT_OPEN",
        `Group order is ${group.status} and cannot accept new cart items.`,
      );
    }

    const eligibleSelections = group.poll.selections.filter(
      (s) =>
        (!s.isRecommendation || s.organizerApproved) &&
        !s.addedToCart &&
        s.dish.restaurantId === group.restaurantId,
    );

    // Concurrency-safe idempotent claim per selection
    let addedCount = 0;
    for (const sel of eligibleSelections) {
      if (!sel.dish.restaurant.isOpen) {
        throw new AppError(
          400,
          "RESTAURANT_CLOSED",
          `${sel.dish.restaurant.name} is currently closed.`,
        );
      }
      const safety = evaluateDishGuardrails(sel.dish, {
        diet: organizer.diet,
        allergens: organizer.allergens,
      });
      if (!safety.safe) {
        throw new AppError(
          400,
          "GUARDRAIL_VIOLATION",
          `Cannot add ${sel.dish.name}: ${safety.reasons.join(", ")}`,
        );
      }

      const claimed = await tx.groupPollSelection.updateMany({
        where: { id: sel.id, addedToCart: false },
        data: { addedToCart: true },
      });
      if (claimed.count !== 1) continue;

      const existingCartItem = await tx.groupOrderItem.findUnique({
        where: {
          groupOrderId_participantId_dishId: {
            groupOrderId: group.id,
            participantId: sel.participantId,
            dishId: sel.dishId,
          },
        },
      });

      if (existingCartItem) {
        await tx.groupOrderItem.update({
          where: { id: existingCartItem.id },
          data: {
            quantity: Math.min(20, existingCartItem.quantity + sel.quantity),
          },
        });
      } else {
        await tx.groupOrderItem.create({
          data: {
            groupOrderId: group.id,
            participantId: sel.participantId,
            dishId: sel.dishId,
            quantity: sel.quantity,
          },
        });
      }
      addedCount += 1;
    }

    return {
      addedCount,
      alreadyAdded: addedCount === 0,
    };
  });

  const groupSummary = await getGroupOrderSummary(shareCode);
  return {
    ...result,
    group: groupSummary,
  };
}
