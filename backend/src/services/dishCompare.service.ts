import type { DietType } from "@prisma/client";
import { z } from "zod";
import { SequentialAiFailoverSession } from "../agent/providers/failover.service";
import { badRequest } from "../lib/errors";
import { prisma } from "../lib/prisma";
import type { AuthenticatedUser } from "../middleware/auth";
import {
  buildDishTransparency,
  evaluateDishGuardrails,
} from "./guardrails.service";
import { getLearnedFoodPreferences } from "./preferences.service";

export const INSUFFICIENT_WINNER_LABEL =
  "Not enough information to determine a reliable winner.";

export const dishComparePrepareSchema = z.object({
  dishIds: z.array(z.string().trim().min(1)).min(1).max(8),
});

export const dishCompareReportSchema = z.object({
  dishIds: z.array(z.string().trim().min(1)).min(2).max(8),
  selectedIngredients: z.array(z.string().trim().min(1)).max(15).optional().default([]),
  selectedTastes: z.array(z.string().trim().min(1)).max(10).optional().default([]),
  acceptedInferredIngredients: z
    .array(z.string().trim().min(1))
    .max(15)
    .optional()
    .default([]),
  acceptedInferredTastes: z
    .array(z.string().trim().min(1))
    .max(10)
    .optional()
    .default([]),
  skippedIngredients: z.boolean().optional().default(false),
  skippedTastes: z.boolean().optional().default(false),
  useAiNarrative: z.boolean().optional().default(false),
});

interface IngredientCatalogDef {
  id: string;
  label: string;
  aliases: string[];
  diets: DietType[];
}

// Derived strictly from verified terms present in backend/data/dishes.json
const CATALOGUE_INGREDIENTS: IngredientCatalogDef[] = [
  { id: "paneer", label: "Paneer", aliases: ["paneer"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "aloo", label: "Potato (Aloo)", aliases: ["aloo", "potato"], diets: ["veg", "eggetarian", "nonveg"] },
  { id: "dal", label: "Dal / Lentils", aliases: ["dal"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "rice", label: "Rice / Biryani / Pulao", aliases: ["rice", "biryani", "pulao", "khichdi"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "sprouts", label: "Sprouts", aliases: ["sprouts"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "chole", label: "Chole (Chickpeas)", aliases: ["chole"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "noodles", label: "Noodles", aliases: ["noodles"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "chilli", label: "Chilli", aliases: ["chilli"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "butter", label: "Butter", aliases: ["butter"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "chocolate", label: "Chocolate", aliases: ["chocolate", "brownie"], diets: ["veg", "jain", "eggetarian", "nonveg"] },
  { id: "egg", label: "Egg", aliases: ["egg", "omelette", "bhurji"], diets: ["eggetarian", "nonveg"] },
  { id: "chicken", label: "Chicken", aliases: ["chicken"], diets: ["nonveg"] },
  { id: "fish", label: "Fish", aliases: ["fish"], diets: ["nonveg"] },
  { id: "prawn", label: "Prawn", aliases: ["prawn"], diets: ["nonveg"] },
];

export const TASTE_OPTIONS = [
  { id: "spicy", label: "Spicy", description: "Higher heat (spice level ≥ 3/5)" },
  { id: "mild", label: "Mild", description: "Gentle spice (spice level ≤ 1/5)" },
  { id: "tangy", label: "Tangy", description: "Chaat, citrus, or tangy flavors" },
  { id: "creamy", label: "Creamy", description: "Butter, malai, korma, or custard style" },
  { id: "savory", label: "Savory", description: "Hearty spiced curries, rice, or snacks" },
  { id: "sweet", label: "Sweet", description: "Desserts and sweet treats" },
] as const;

export type TasteId = (typeof TASTE_OPTIONS)[number]["id"];

function normalizeIngredientTerm(raw: string): string {
  const clean = raw.trim().toLowerCase();
  for (const item of CATALOGUE_INGREDIENTS) {
    if (item.id === clean || item.aliases.includes(clean)) {
      return item.id;
    }
  }
  return clean;
}

function normalizeTasteTerm(raw: string): string {
  return raw.trim().toLowerCase();
}

function extractIngredientsFromDishName(
  dishName: string,
  cuisine: string,
): { matched: string[]; infoStatus: "name_and_cuisine_only" } {
  const hay = `${dishName} ${cuisine}`.toLowerCase();
  const matched: string[] = [];
  for (const def of CATALOGUE_INGREDIENTS) {
    if (def.aliases.some((alias) => hay.includes(alias))) {
      matched.push(def.id);
    }
  }
  return { matched, infoStatus: "name_and_cuisine_only" };
}

function extractTasteSignalsFromDish(params: {
  name: string;
  cuisine: string;
  spiceLevel: number;
  vegType: string;
  reviewComments: string[];
}): {
  supportedTastes: TasteId[];
  evidence: string[];
  hasVerifiedTasteReviews: boolean;
} {
  const n = params.name.toLowerCase();
  const c = params.cuisine.toLowerCase();
  const reviewsText = params.reviewComments.join(" ").toLowerCase();
  const tastes = new Set<TasteId>();
  const evidence: string[] = [];

  if (params.spiceLevel >= 3) {
    tastes.add("spicy");
    evidence.push(`Catalogue spice level is ${params.spiceLevel}/5`);
  } else if (params.spiceLevel <= 1) {
    tastes.add("mild");
    evidence.push(`Catalogue spice level is ${params.spiceLevel}/5 (mild)`);
  }

  if (
    c === "desserts" ||
    /gulab jamun|halwa|rasmalai|brownie|custard|kheer|sweet|chocolate/.test(n)
  ) {
    tastes.add("sweet");
    evidence.push("Categorized as dessert / sweet dish in catalogue");
  }

  if (c === "street food" || /chaat|bhel|pani puri|sev puri|dahi puri/.test(n)) {
    tastes.add("tangy");
    tastes.add("savory");
    evidence.push("Street-food / chaat item in catalogue");
  }

  if (/butter|malai|korma|makhani|custard|rasmalai/.test(n)) {
    tastes.add("creamy");
    evidence.push("Dish name indicates butter/cream/custard style");
  }

  if (
    !tastes.has("sweet") &&
    (/biryani|curry|masala|dosa|vada|idli|dal|chole|tikka|noodles|fried rice|samosa|poha|paratha|upma/.test(
      n,
    ) ||
      params.spiceLevel >= 2)
  ) {
    tastes.add("savory");
    evidence.push(`Savory ${params.cuisine} dish`);
  }

  // Only inspect genuine DishReview comments if reviews exist
  let hasVerifiedTasteReviews = false;
  if (params.reviewComments.length > 0) {
    for (const opt of TASTE_OPTIONS) {
      if (reviewsText.includes(opt.id)) {
        tastes.add(opt.id);
        hasVerifiedTasteReviews = true;
        evidence.push(`Mentioned as "${opt.id}" in verified customer review`);
      }
    }
  }

  return {
    supportedTastes: Array.from(tastes),
    evidence: Array.from(new Set(evidence)),
    hasVerifiedTasteReviews,
  };
}

export interface OrderInferenceResult {
  hasSufficientHistory: boolean;
  deliveredOrdersAnalyzed: number;
  suggestedIngredients: Array<{
    id: string;
    label: string;
    orderCount: number;
    evidence: string;
  }>;
  suggestedTastes: Array<{
    id: TasteId;
    label: string;
    evidence: string;
  }>;
  suggestedCuisines: Array<{ cuisine: string; orderCount: number }>;
  summary: string;
}

async function analyzeOrderHistoryPreferences(
  user: AuthenticatedUser | undefined,
): Promise<OrderInferenceResult> {
  if (!user) {
    return {
      hasSufficientHistory: false,
      deliveredOrdersAnalyzed: 0,
      suggestedIngredients: [],
      suggestedTastes: [],
      suggestedCuisines: [],
      summary:
        "Sign in with past delivered orders to see personalized preference suggestions, or choose options below.",
    };
  }

  const [deliveredOrders, learned] = await Promise.all([
    prisma.order.findMany({
      where: { userId: user.id, status: "DELIVERED" },
      orderBy: { deliveredAt: "desc" },
      take: 25,
      include: {
        restaurant: { select: { cuisine: true } },
        items: true,
      },
    }),
    getLearnedFoodPreferences(user),
  ]);

  if (deliveredOrders.length === 0) {
    return {
      hasSufficientHistory: false,
      deliveredOrdersAnalyzed: 0,
      suggestedIngredients: [],
      suggestedTastes: [],
      suggestedCuisines: [],
      summary:
        "Not enough delivered order history to reliably infer ingredient or taste preferences.",
    };
  }

  const orderedDishIds = Array.from(
    new Set(deliveredOrders.flatMap((o) => o.items.map((i) => i.dishId))),
  );
  const dishMetaRows =
    orderedDishIds.length > 0
      ? await prisma.dish.findMany({
          where: { id: { in: orderedDishIds } },
          select: { id: true, spiceLevel: true, name: true },
        })
      : [];
  const spiceByDishId = new Map(dishMetaRows.map((d) => [d.id, d.spiceLevel]));

  const ingredientCounts = new Map<string, number>();
  const cuisineCounts = new Map<string, number>();
  let spicyOrders = 0;
  let mildOrders = 0;
  let totalOrderedItems = 0;

  for (const order of deliveredOrders) {
    cuisineCounts.set(
      order.restaurant.cuisine,
      (cuisineCounts.get(order.restaurant.cuisine) ?? 0) + 1,
    );

    for (const item of order.items) {
      totalOrderedItems += item.quantity;
      const lower = item.dishName.toLowerCase();
      for (const def of CATALOGUE_INGREDIENTS) {
        if (def.aliases.some((alias) => lower.includes(alias))) {
          ingredientCounts.set(
            def.id,
            (ingredientCounts.get(def.id) ?? 0) + item.quantity,
          );
        }
      }
      const sp = spiceByDishId.get(item.dishId);
      if (typeof sp === "number") {
        if (sp >= 3) spicyOrders += item.quantity;
        else if (sp <= 1) mildOrders += item.quantity;
      }
    }
  }

  const allowedIngredients = new Set(
    CATALOGUE_INGREDIENTS.filter((d) => d.diets.includes(user.diet)).map((d) => d.id),
  );

  // Only suggest an ingredient when genuinely ordered >= 2 times across delivered orders
  const suggestedIngredients = Array.from(ingredientCounts.entries())
    .filter(([id, count]) => count >= 2 && allowedIngredients.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id, count]) => {
      const def = CATALOGUE_INGREDIENTS.find((d) => d.id === id)!;
      return {
        id,
        label: def.label,
        orderCount: count,
        evidence: `Ordered ${count} times across ${deliveredOrders.length} delivered order(s)`,
      };
    });

  const suggestedTastes: Array<{ id: TasteId; label: string; evidence: string }> =
    [];
  if (totalOrderedItems >= 2 && spicyOrders / totalOrderedItems >= 0.5) {
    suggestedTastes.push({
      id: "spicy",
      label: "Spicy",
      evidence: `${spicyOrders} of ${totalOrderedItems} delivered items had spice level ≥ 3/5`,
    });
  } else if (totalOrderedItems >= 2 && mildOrders / totalOrderedItems >= 0.5) {
    suggestedTastes.push({
      id: "mild",
      label: "Mild",
      evidence: `${mildOrders} of ${totalOrderedItems} delivered items had mild spice (≤ 1/5)`,
    });
  } else if (learned.inferredSpicePreference !== null) {
    if (learned.inferredSpicePreference >= 3) {
      suggestedTastes.push({
        id: "spicy",
        label: "Spicy",
        evidence: `Average spice rating ${learned.inferredSpicePreference}/5 across liked/saved dishes`,
      });
    } else if (learned.inferredSpicePreference <= 1.5) {
      suggestedTastes.push({
        id: "mild",
        label: "Mild",
        evidence: `Average spice rating ${learned.inferredSpicePreference}/5 across liked/saved dishes`,
      });
    }
  }

  const suggestedCuisines = Array.from(cuisineCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cuisine, orderCount]) => ({ cuisine, orderCount }));

  const hasSufficientHistory =
    suggestedIngredients.length > 0 ||
    suggestedTastes.length > 0 ||
    suggestedCuisines.length > 0;

  let summary: string;
  if (suggestedIngredients.length > 0) {
    const top = suggestedIngredients[0]!;
    summary = `Based on your previous delivered orders, you may enjoy ${top.label.toLowerCase()}-based dishes (${top.evidence}).`;
  } else if (suggestedTastes.length > 0) {
    const topTaste = suggestedTastes[0]!;
    summary = `Based on your previous delivered orders, you may prefer ${topTaste.label.toLowerCase()} flavors (${topTaste.evidence}).`;
  } else if (suggestedCuisines.length > 0) {
    const topC = suggestedCuisines[0]!;
    summary = `Based on your previous delivered orders, you frequently order ${topC.cuisine} cuisine (${topC.orderCount} orders).`;
  } else {
    summary = `Analyzed ${deliveredOrders.length} delivered order(s), but there are not enough repeated ingredient or taste patterns yet to infer a reliable preference.`;
  }

  return {
    hasSufficientHistory,
    deliveredOrdersAnalyzed: deliveredOrders.length,
    suggestedIngredients,
    suggestedTastes,
    suggestedCuisines,
    summary,
  };
}

export async function prepareDishComparison(
  user: AuthenticatedUser | undefined,
  dishIds: string[],
) {
  const uniqueIds = Array.from(new Set(dishIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    throw badRequest("Select at least one dish to compare.");
  }

  const rows = await prisma.dish.findMany({
    where: { id: { in: uniqueIds } },
    include: {
      restaurant: {
        select: {
          id: true,
          name: true,
          city: true,
          cuisine: true,
          isOpen: true,
          rating: true,
        },
      },
      reviews: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { rating: true, comment: true },
      },
    },
  });

  const byId = new Map(rows.map((d) => [d.id, d]));
  const unavailableDishIds = uniqueIds.filter((id) => !byId.has(id));
  const orderedRows = uniqueIds
    .map((id) => byId.get(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  const profile = user
    ? { diet: user.diet, allergens: user.allergens, maxBudget: user.budget }
    : { diet: "nonveg" as DietType, allergens: [] as string[], maxBudget: null };

  const [orderInferredSuggestions] = await Promise.all([
    analyzeOrderHistoryPreferences(user),
  ]);

  const dishes = orderedRows.map((d) => {
    const safety = evaluateDishGuardrails(d, profile);
    const transparency = buildDishTransparency(d, profile);
    const ingredientInfo = extractIngredientsFromDishName(
      d.name,
      d.restaurant.cuisine,
    );
    const tasteSignals = extractTasteSignalsFromDish({
      name: d.name,
      cuisine: d.restaurant.cuisine,
      spiceLevel: d.spiceLevel,
      vegType: d.vegType,
      reviewComments: d.reviews.map((r) => r.comment),
    });

    return {
      id: d.id,
      name: d.name,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      price: d.price,
      prepMinutes: d.prepMinutes,
      rating: d.rating,
      restaurant: d.restaurant,
      safeForProfile: safety.safe && d.restaurant.isOpen,
      dietAllowed: safety.dietAllowed,
      allergenSafe: safety.allergenSafe,
      withinBudget: safety.withinBudget,
      exclusionReasons: !d.restaurant.isOpen
        ? ["Restaurant currently closed", ...safety.reasons]
        : safety.reasons,
      transparency,
      detectedIngredientsFromName: ingredientInfo.matched,
      supportedTasteTags: tasteSignals.supportedTastes,
      verifiedReviewCount: d.reviews.length,
    };
  });

  const dietScope: DietType = user?.diet ?? "nonveg";
  const availableIngredientOptions = CATALOGUE_INGREDIENTS.filter((item) =>
    item.diets.includes(dietScope),
  ).map((item) => ({
    id: item.id,
    label: item.label,
  }));

  return {
    dishes,
    unavailableDishIds,
    profileGuardrails: user
      ? {
          authenticated: true,
          diet: user.diet,
          allergens: user.allergens,
          budget: user.budget,
          city: user.city,
        }
      : {
          authenticated: false,
          diet: null,
          allergens: [],
          budget: null,
          city: null,
        },
    missingCategories: {
      // User profile stores mandatory diet/allergens/budget, not explicit ingredient/taste preferences
      ingredientsMissing: true,
      tastesMissing: true,
    },
    availableIngredientOptions,
    availableTasteOptions: TASTE_OPTIONS,
    orderInferredSuggestions,
  };
}

interface CategoryWinner {
  category: string;
  winnerDishId: string | null;
  winnerDishName: string | null;
  restaurantName: string | null;
  sufficientData: boolean;
  headline: string;
  reason: string;
}

export async function generateDishComparisonReport(
  user: AuthenticatedUser | undefined,
  rawInput: z.infer<typeof dishCompareReportSchema>,
) {
  const uniqueIds = Array.from(
    new Set(rawInput.dishIds.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniqueIds.length < 2) {
    throw badRequest("Select at least 2 distinct dishes to run Final Compare.");
  }

  const confirmedIngredients = rawInput.skippedIngredients
    ? []
    : Array.from(
        new Set(rawInput.selectedIngredients.map(normalizeIngredientTerm).filter(Boolean)),
      );
  const inferredAcceptedIngredients = rawInput.skippedIngredients
    ? []
    : Array.from(
        new Set(
          rawInput.acceptedInferredIngredients
            .map(normalizeIngredientTerm)
            .filter((x) => x && !confirmedIngredients.includes(x)),
        ),
      );

  const confirmedTastes = rawInput.skippedTastes
    ? []
    : Array.from(new Set(rawInput.selectedTastes.map(normalizeTasteTerm).filter(Boolean)));
  const inferredAcceptedTastes = rawInput.skippedTastes
    ? []
    : Array.from(
        new Set(
          rawInput.acceptedInferredTastes
            .map(normalizeTasteTerm)
            .filter((x) => x && !confirmedTastes.includes(x)),
        ),
      );

  const prepared = await prepareDishComparison(user, uniqueIds);
  if (prepared.dishes.length < 2) {
    throw badRequest(
      prepared.unavailableDishIds.length > 0
        ? "Some selected dishes are no longer available; ensure at least 2 valid dishes remain."
        : "At least 2 valid dishes are required for comparison.",
    );
  }

  // If user skipped explicit taste choices, only note passive order inference when delivered orders genuinely exist
  const passiveInferredIngredients =
    confirmedIngredients.length === 0 &&
    inferredAcceptedIngredients.length === 0 &&
    prepared.orderInferredSuggestions.suggestedIngredients.length > 0
      ? prepared.orderInferredSuggestions.suggestedIngredients.map((i) => i.id)
      : [];
  const passiveInferredTastes =
    confirmedTastes.length === 0 &&
    inferredAcceptedTastes.length === 0 &&
    prepared.orderInferredSuggestions.suggestedTastes.length > 0
      ? prepared.orderInferredSuggestions.suggestedTastes.map((t) => t.id)
      : [];

  const activeInferredIngredients =
    inferredAcceptedIngredients.length > 0
      ? inferredAcceptedIngredients
      : passiveInferredIngredients;
  const activeInferredTastes =
    inferredAcceptedTastes.length > 0 ? inferredAcceptedTastes : passiveInferredTastes;

  const fullRows = await prisma.dish.findMany({
    where: { id: { in: prepared.dishes.map((d) => d.id) } },
    include: {
      restaurant: { select: { id: true, name: true, city: true, cuisine: true, isOpen: true } },
      reviews: { orderBy: { createdAt: "desc" }, take: 10, select: { rating: true, comment: true } },
    },
  });
  const fullMap = new Map(fullRows.map((d) => [d.id, d]));

  const minSafePrice = (() => {
    const safePrices = prepared.dishes
      .filter((d) => d.safeForProfile)
      .map((d) => d.price);
    return safePrices.length > 0 ? Math.min(...safePrices) : null;
  })();

  const evaluatedDishes = prepared.dishes.map((d) => {
    const full = fullMap.get(d.id);
    const tasteAnalysis = extractTasteSignalsFromDish({
      name: d.name,
      cuisine: d.restaurant.cuisine,
      spiceLevel: d.spiceLevel,
      vegType: d.vegType,
      reviewComments: full?.reviews.map((r) => r.comment) ?? [],
    });

    const matchedConfirmedIngredients = d.detectedIngredientsFromName.filter((ing) =>
      confirmedIngredients.includes(ing),
    );
    const matchedInferredIngredients = d.detectedIngredientsFromName.filter((ing) =>
      activeInferredIngredients.includes(ing),
    );

    const matchedConfirmedTastes = tasteAnalysis.supportedTastes.filter((t) =>
      confirmedTastes.includes(t),
    );
    const matchedInferredTastes = tasteAnalysis.supportedTastes.filter((t) =>
      activeInferredTastes.includes(t),
    );

    const relativePriceDiff =
      minSafePrice !== null ? d.price - minSafePrice : 0;

    // Composite score applies ONLY to guardrail-safe open dishes
    let compositeScore = 0;
    if (d.safeForProfile) {
      compositeScore += d.rating * 10;
      if (d.withinBudget) compositeScore += 15;
      if (minSafePrice !== null && d.price === minSafePrice) compositeScore += 10;
      compositeScore += matchedConfirmedIngredients.length * 18;
      compositeScore += matchedInferredIngredients.length * 8;
      compositeScore += matchedConfirmedTastes.length * 15;
      compositeScore += matchedInferredTastes.length * 7;
      if (user?.diet === "jain" && d.jainFriendly) compositeScore += 10;
    }

    return {
      ...d,
      relativePriceDiff,
      matchedConfirmedIngredients,
      matchedInferredIngredients,
      ingredientUnavailableNote:
        "Full ingredient list is not stored in the catalogue; only dish-name/cuisine keywords are verifiable.",
      matchedConfirmedTastes,
      matchedInferredTastes,
      tasteEvidence: tasteAnalysis.evidence,
      tasteNote:
        tasteAnalysis.evidence.length > 0
          ? tasteAnalysis.evidence.join("; ")
          : "No taste feedback or flavor description recorded in catalogue.",
      compositeScore,
    };
  });

  const eligibleSafeDishes = evaluatedDishes.filter((d) => d.safeForProfile);

  // Category-wise winners (NEVER fabricated if data is insufficient!)
  const categoryWinners: CategoryWinner[] = [];

  // 1. Best Price
  if (eligibleSafeDishes.length >= 2) {
    const sorted = [...eligibleSafeDishes].sort(
      (a, b) => a.price - b.price || b.rating - a.rating,
    );
    const best = sorted[0]!;
    const second = sorted[1]!;
    if (best.price === second.price && sorted.every((x) => x.price === best.price)) {
      categoryWinners.push({
        category: "Best Price",
        winnerDishId: null,
        winnerDishName: null,
        restaurantName: null,
        sufficientData: false,
        headline: INSUFFICIENT_WINNER_LABEL,
        reason: `All eligible dishes share the same price (₹${best.price}).`,
      });
    } else {
      categoryWinners.push({
        category: "Best Price",
        winnerDishId: best.id,
        winnerDishName: best.name,
        restaurantName: best.restaurant.name,
        sufficientData: true,
        headline: `${best.name} (₹${best.price})`,
        reason: `Lowest price among eligible safe dishes (₹${second.price - best.price} cheaper than next option).`,
      });
    }
  } else if (eligibleSafeDishes.length === 1) {
    const only = eligibleSafeDishes[0]!;
    categoryWinners.push({
      category: "Best Price",
      winnerDishId: only.id,
      winnerDishName: only.name,
      restaurantName: only.restaurant.name,
      sufficientData: true,
      headline: `${only.name} (₹${only.price})`,
      reason: "Only eligible dish satisfying your safety guardrails.",
    });
  } else {
    categoryWinners.push({
      category: "Best Price",
      winnerDishId: null,
      winnerDishName: null,
      restaurantName: null,
      sufficientData: false,
      headline: INSUFFICIENT_WINNER_LABEL,
      reason: "No safe eligible dishes available to rank price.",
    });
  }

  // 2. Best Ingredient Match
  const hasIngredientCriteria =
    confirmedIngredients.length > 0 || activeInferredIngredients.length > 0;
  if (!hasIngredientCriteria || eligibleSafeDishes.length === 0) {
    categoryWinners.push({
      category: "Best Ingredient Match",
      winnerDishId: null,
      winnerDishName: null,
      restaurantName: null,
      sufficientData: false,
      headline: INSUFFICIENT_WINNER_LABEL,
      reason:
        eligibleSafeDishes.length === 0
          ? "No safe eligible dishes pass dietary/allergen checks."
          : "Full ingredient lists are unavailable and no ingredient preferences were provided.",
    });
  } else {
    const rankedIng = [...eligibleSafeDishes]
      .map((d) => ({
        dish: d,
        score:
          d.matchedConfirmedIngredients.length * 2 +
          d.matchedInferredIngredients.length,
        matched: Array.from(
          new Set([...d.matchedConfirmedIngredients, ...d.matchedInferredIngredients]),
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.dish.rating - a.dish.rating);

    if (rankedIng.length === 0) {
      categoryWinners.push({
        category: "Best Ingredient Match",
        winnerDishId: null,
        winnerDishName: null,
        restaurantName: null,
        sufficientData: false,
        headline: INSUFFICIENT_WINNER_LABEL,
        reason:
          "None of the eligible dishes confirm the selected ingredient keywords in catalogue metadata.",
      });
    } else {
      const top = rankedIng[0]!;
      const sourceLabel =
        top.dish.matchedConfirmedIngredients.length > 0
          ? "user-selected"
          : "order-inferred";
      categoryWinners.push({
        category: "Best Ingredient Match",
        winnerDishId: top.dish.id,
        winnerDishName: top.dish.name,
        restaurantName: top.dish.restaurant.name,
        sufficientData: true,
        headline: `${top.dish.name}`,
        reason: `Matches ${sourceLabel} ingredient(s): ${top.matched.join(", ")} (from dish/cuisine name).`,
      });
    }
  }

  // 3. Best Taste Match
  const hasTasteCriteria =
    confirmedTastes.length > 0 || activeInferredTastes.length > 0;
  if (!hasTasteCriteria || eligibleSafeDishes.length === 0) {
    categoryWinners.push({
      category: "Best Taste Match",
      winnerDishId: null,
      winnerDishName: null,
      restaurantName: null,
      sufficientData: false,
      headline: INSUFFICIENT_WINNER_LABEL,
      reason:
        eligibleSafeDishes.length === 0
          ? "No safe eligible dishes pass dietary/allergen checks."
          : "No taste preference selected and insufficient taste reviews to determine a taste winner.",
    });
  } else {
    const rankedTaste = [...eligibleSafeDishes]
      .map((d) => ({
        dish: d,
        score:
          d.matchedConfirmedTastes.length * 2 +
          d.matchedInferredTastes.length,
        matched: Array.from(
          new Set([...d.matchedConfirmedTastes, ...d.matchedInferredTastes]),
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.dish.rating - a.dish.rating);

    if (rankedTaste.length === 0) {
      categoryWinners.push({
        category: "Best Taste Match",
        winnerDishId: null,
        winnerDishName: null,
        restaurantName: null,
        sufficientData: false,
        headline: INSUFFICIENT_WINNER_LABEL,
        reason:
          "Available spice/cuisine metadata does not confirm a match for your selected taste preference.",
      });
    } else {
      const top = rankedTaste[0]!;
      const sourceLabel =
        top.dish.matchedConfirmedTastes.length > 0
          ? "selected"
          : "order-inferred";
      categoryWinners.push({
        category: "Best Taste Match",
        winnerDishId: top.dish.id,
        winnerDishName: top.dish.name,
        restaurantName: top.dish.restaurant.name,
        sufficientData: true,
        headline: `${top.dish.name}`,
        reason: `Matches ${sourceLabel} taste (${top.matched.join(", ")}) — ${top.dish.tasteEvidence[0] ?? "verified metadata"}.`,
      });
    }
  }

  // 4. Best Dietary Compatibility
  if (eligibleSafeDishes.length === 0) {
    categoryWinners.push({
      category: "Best Dietary Compatibility",
      winnerDishId: null,
      winnerDishName: null,
      restaurantName: null,
      sufficientData: false,
      headline: INSUFFICIENT_WINNER_LABEL,
      reason: "None of the selected dishes satisfy your mandatory dietary and allergen guardrails.",
    });
  } else {
    const topDiet = [...eligibleSafeDishes].sort(
      (a, b) =>
        Number(b.jainFriendly) - Number(a.jainFriendly) ||
        b.rating - a.rating ||
        a.price - b.price,
    )[0]!;
    categoryWinners.push({
      category: "Best Dietary Compatibility",
      winnerDishId: topDiet.id,
      winnerDishName: topDiet.name,
      restaurantName: topDiet.restaurant.name,
      sufficientData: true,
      headline: `${topDiet.name}`,
      reason: topDiet.jainFriendly
        ? `Certified Jain-friendly ${topDiet.vegType} dish with safe allergen check.`
        : `Compatible with ${user?.diet ?? "your"} diet and free of blocked allergens.`,
    });
  }

  // 5. Best Spice-Level Match
  const targetSpiceMode = confirmedTastes.includes("spicy") || activeInferredTastes.includes("spicy")
    ? "spicy"
    : confirmedTastes.includes("mild") || activeInferredTastes.includes("mild")
      ? "mild"
      : null;

  if (!targetSpiceMode || eligibleSafeDishes.length === 0) {
    categoryWinners.push({
      category: "Best Spice-Level Match",
      winnerDishId: null,
      winnerDishName: null,
      restaurantName: null,
      sufficientData: false,
      headline: INSUFFICIENT_WINNER_LABEL,
      reason:
        eligibleSafeDishes.length === 0
          ? "No safe eligible dishes pass dietary/allergen checks."
          : "No target spice preference (Spicy or Mild) was confirmed or inferred from orders.",
    });
  } else {
    const topSpice = [...eligibleSafeDishes].sort((a, b) =>
      targetSpiceMode === "spicy"
        ? b.spiceLevel - a.spiceLevel || b.rating - a.rating
        : a.spiceLevel - b.spiceLevel || b.rating - a.rating,
    )[0]!;
    categoryWinners.push({
      category: "Best Spice-Level Match",
      winnerDishId: topSpice.id,
      winnerDishName: topSpice.name,
      restaurantName: topSpice.restaurant.name,
      sufficientData: true,
      headline: `${topSpice.name} (Spice ${topSpice.spiceLevel}/5)`,
      reason: `Best matches ${targetSpiceMode} preference using catalogue spice level ${topSpice.spiceLevel}/5.`,
    });
  }

  // 6. Best Budget Fit
  if (eligibleSafeDishes.length === 0) {
    categoryWinners.push({
      category: "Best Budget Fit",
      winnerDishId: null,
      winnerDishName: null,
      restaurantName: null,
      sufficientData: false,
      headline: INSUFFICIENT_WINNER_LABEL,
      reason: "No safe eligible dishes available.",
    });
  } else if (typeof user?.budget === "number") {
    const within = eligibleSafeDishes.filter((d) => d.price <= user.budget);
    if (within.length === 0) {
      categoryWinners.push({
        category: "Best Budget Fit",
        winnerDishId: null,
        winnerDishName: null,
        restaurantName: null,
        sufficientData: false,
        headline: INSUFFICIENT_WINNER_LABEL,
        reason: `None of the eligible dishes fit within your saved ₹${user.budget} budget.`,
      });
    } else {
      const topBudget = [...within].sort(
        (a, b) => b.rating / b.price - a.rating / a.price || a.price - b.price,
      )[0]!;
      categoryWinners.push({
        category: "Best Budget Fit",
        winnerDishId: topBudget.id,
        winnerDishName: topBudget.name,
        restaurantName: topBudget.restaurant.name,
        sufficientData: true,
        headline: `${topBudget.name} (₹${topBudget.price})`,
        reason: `Fits ₹${user.budget} budget with ₹${user.budget - topBudget.price} headroom and ${topBudget.rating.toFixed(1)}★ rating.`,
      });
    }
  } else {
    const lowest = [...eligibleSafeDishes].sort((a, b) => a.price - b.price)[0]!;
    categoryWinners.push({
      category: "Best Budget Fit",
      winnerDishId: lowest.id,
      winnerDishName: lowest.name,
      restaurantName: lowest.restaurant.name,
      sufficientData: true,
      headline: `${lowest.name} (₹${lowest.price})`,
      reason: "Best value lowest price among eligible dishes (no saved budget cap set).",
    });
  }

  // 7. Best Overall Recommendation (strictly guardrail-safe dishes only!)
  const overallWinner =
    eligibleSafeDishes.length > 0
      ? [...eligibleSafeDishes].sort(
          (a, b) =>
            b.compositeScore - a.compositeScore ||
            b.rating - a.rating ||
            a.price - b.price,
        )[0]!
      : null;

  categoryWinners.push({
    category: "Best Overall Recommendation",
    winnerDishId: overallWinner?.id ?? null,
    winnerDishName: overallWinner?.name ?? null,
    restaurantName: overallWinner?.restaurant.name ?? null,
    sufficientData: Boolean(overallWinner),
    headline: overallWinner
      ? `${overallWinner.name} · ${overallWinner.restaurant.name}`
      : INSUFFICIENT_WINNER_LABEL,
    reason: overallWinner
      ? `Highest composite score (${overallWinner.rating.toFixed(1)}★, ₹${overallWinner.price}) while strictly satisfying all mandatory dietary and allergen guardrails.`
      : "No candidate dish satisfies mandatory dietary, allergen, and open-restaurant requirements.",
  });

  const unavailableDataNotes = [
    "Full structured ingredient breakdowns are unavailable in the catalogue (ingredient matches reflect dish names and cuisines only).",
    ...(evaluatedDishes.some((d) => d.transparency.allergenInfoStatus === "unavailable")
      ? [
          "One or more dishes lack allergen metadata and are excluded as unsafe by server guardrails.",
        ]
      : []),
    ...(evaluatedDishes.every((d) => d.verifiedReviewCount === 0)
      ? [
          "No verified customer text reviews exist yet for these dishes; taste notes use spice level and dish names only.",
        ]
      : []),
  ];

  const userConfirmedCriteria = [
    ...(confirmedIngredients.length > 0
      ? [`Selected ingredients: ${confirmedIngredients.join(", ")}`]
      : []),
    ...(confirmedTastes.length > 0
      ? [`Selected tastes: ${confirmedTastes.join(", ")}`]
      : []),
  ];

  const inferredCriteriaUsed = [
    ...(activeInferredIngredients.length > 0
      ? [`Inferred from delivered orders (ingredients): ${activeInferredIngredients.join(", ")}`]
      : []),
    ...(activeInferredTastes.length > 0
      ? [`Inferred from delivered orders (taste/spice): ${activeInferredTastes.join(", ")}`]
      : []),
  ];

  let deterministicSummary = overallWinner
    ? `Sprout recommends ${overallWinner.name} from ${overallWinner.restaurant.name} (₹${overallWinner.price}, ★${overallWinner.rating.toFixed(1)}, spice ${overallWinner.spiceLevel}/5) because it passes every dietary and allergen guardrail and achieved the strongest overall fit${userConfirmedCriteria.length > 0 ? ` for your selected preferences` : inferredCriteriaUsed.length > 0 ? ` using patterns from your delivered orders` : ""}.`
    : "Sprout cannot recommend any of these dishes because none pass all mandatory dietary, allergen, and open-restaurant safety checks.";

  if (rawInput.useAiNarrative && overallWinner) {
    try {
      const session = new SequentialAiFailoverSession();
      const { result } = await session.executeTurn({
        messages: [
          {
            role: "system",
            content:
              "You are Sprout. Write 2 concise sentences explaining why the verified overall winner won using ONLY the supplied JSON facts. Never invent ingredients, discounts, or tastes.",
          },
          {
            role: "user",
            content: JSON.stringify({
              winner: overallWinner.name,
              restaurant: overallWinner.restaurant.name,
              price: overallWinner.price,
              rating: overallWinner.rating,
              spiceLevel: overallWinner.spiceLevel,
              confirmed: userConfirmedCriteria,
              inferred: inferredCriteriaUsed,
              unavailable: unavailableDataNotes[0],
            }),
          },
        ],
        tools: [],
        onToken: () => undefined,
      });
      if (result.text.trim()) {
        deterministicSummary = result.text.trim();
      }
      session.getSummary();
    } catch {
      // Keep deterministic explanation cleanly if all AI providers are unavailable
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    dishes: evaluatedDishes,
    categoryWinners,
    recommendation: {
      dishId: overallWinner?.id ?? null,
      dishName: overallWinner?.name ?? null,
      restaurantId: overallWinner?.restaurant.id ?? null,
      restaurantName: overallWinner?.restaurant.name ?? null,
      explanation: deterministicSummary,
      mandatoryGuardrailsApplied: user
        ? [
            `Diet: ${user.diet}`,
            `Blocked allergens: ${user.allergens.length > 0 ? user.allergens.join(", ") : "none"}`,
            `Budget ceiling: ₹${user.budget}`,
          ]
        : ["Guest view (no saved dietary/allergen profile restrictions)"],
      confirmedCriteria: userConfirmedCriteria,
      inferredCriteria: inferredCriteriaUsed,
      skippedCategories: {
        ingredients: rawInput.skippedIngredients,
        tastes: rawInput.skippedTastes,
      },
      unavailableData: unavailableDataNotes,
    },
    profileGuardrails: prepared.profileGuardrails,
    orderInferredSuggestions: prepared.orderInferredSuggestions,
  };
}
