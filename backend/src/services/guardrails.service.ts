import type { DietType, VegType } from "@prisma/client";
import { normalizeAllergen } from "../lib/constants";

export interface GuardrailDishInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[] | null | undefined;
  price: number;
}

export interface GuardrailEvaluation {
  safe: boolean;
  dietAllowed: boolean;
  allergenSafe: boolean;
  withinBudget: boolean;
  matchedAllergens: string[];
  reasons: string[];
}

export function isDishAllowedForDiet(
  dish: Pick<GuardrailDishInput, "vegType" | "jainFriendly">,
  diet: DietType,
): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return (
        dish.vegType === "veg" ||
        dish.vegType === "egg" ||
        dish.vegType === "nonveg"
      );
    default:
      return false;
  }
}

export function checkDishAllergens(
  dish: Pick<GuardrailDishInput, "vegType" | "allergens">,
  userAllergens: string[],
): { safe: boolean; matchedAllergens: string[]; ambiguous: boolean } {
  // Fail safely when allergen metadata is missing or non-array
  if (!Array.isArray(dish.allergens)) {
    return { safe: false, matchedAllergens: [], ambiguous: true };
  }

  const normalizedUser = new Set(
    userAllergens.map(normalizeAllergen).filter(Boolean),
  );
  if (normalizedUser.size === 0) {
    return { safe: true, matchedAllergens: [], ambiguous: false };
  }

  const matched = new Set<string>();

  for (const raw of dish.allergens) {
    if (typeof raw !== "string" || raw.trim().length === 0) {
      return { safe: false, matchedAllergens: [], ambiguous: true };
    }
    const normalizedDishAllergen = normalizeAllergen(raw);
    if (normalizedUser.has(normalizedDishAllergen)) {
      matched.add(normalizedDishAllergen);
    }
  }

  // Defense in depth: egg dishes conflict with egg allergen even if omitted
  if (dish.vegType === "egg" && normalizedUser.has("egg")) {
    matched.add("egg");
  }

  const matchedList = Array.from(matched).sort();
  return {
    safe: matchedList.length === 0,
    matchedAllergens: matchedList,
    ambiguous: false,
  };
}

export function evaluateDishGuardrails(
  dish: GuardrailDishInput,
  options: {
    diet: DietType;
    allergens: string[];
    maxBudget?: number | null;
  },
): GuardrailEvaluation {
  const reasons: string[] = [];

  const dietAllowed = isDishAllowedForDiet(dish, options.diet);
  if (!dietAllowed) {
    if (options.diet === "jain") {
      reasons.push("Not certified Jain-friendly vegetarian");
    } else if (options.diet === "veg") {
      reasons.push(`Not vegetarian (${dish.vegType})`);
    } else if (options.diet === "eggetarian") {
      reasons.push("Contains non-vegetarian ingredients");
    } else {
      reasons.push("Incompatible dietary category");
    }
  }

  const allergenCheck = checkDishAllergens(dish, options.allergens);
  if (!allergenCheck.safe) {
    if (allergenCheck.ambiguous) {
      reasons.push("Allergen information missing or ambiguous");
    } else {
      reasons.push(
        `Contains blocked allergen: ${allergenCheck.matchedAllergens.join(", ")}`,
      );
    }
  }

  const withinBudget =
    options.maxBudget === undefined ||
    options.maxBudget === null ||
    dish.price <= options.maxBudget;
  if (!withinBudget && options.maxBudget != null) {
    reasons.push(`Exceeds ₹${options.maxBudget} budget`);
  }

  return {
    safe: dietAllowed && allergenCheck.safe && withinBudget,
    dietAllowed,
    allergenSafe: allergenCheck.safe,
    withinBudget,
    matchedAllergens: allergenCheck.matchedAllergens,
    reasons,
  };
}

export interface DishTransparency {
  recordedAllergens: string[];
  ingredientInfoStatus: "unavailable";
  allergenInfoStatus: "recorded" | "none_recorded" | "unavailable";
  dietCompatible: boolean;
  allergenSafe: boolean;
  matchedAllergens: string[];
  exclusionReasons: string[];
  summary: string;
}

export function buildDishTransparency(
  dish: GuardrailDishInput,
  options: {
    diet: DietType;
    allergens: string[];
    maxBudget?: number | null;
  },
): DishTransparency {
  const evalResult = evaluateDishGuardrails(dish, options);
  const recordedAllergens = Array.isArray(dish.allergens)
    ? dish.allergens.filter(
        (a): a is string => typeof a === "string" && a.trim().length > 0,
      )
    : [];
  const hasArray = Array.isArray(dish.allergens);

  const allergenInfoStatus: DishTransparency["allergenInfoStatus"] = !hasArray
    ? "unavailable"
    : recordedAllergens.length > 0
      ? "recorded"
      : "none_recorded";

  let summary: string;
  if (!evalResult.allergenSafe) {
    if (allergenInfoStatus === "unavailable") {
      summary =
        "Excluded safely because allergen metadata is unavailable and cannot be confirmed safe for your restrictions.";
    } else {
      summary = `Excluded because recorded allergen information (${evalResult.matchedAllergens.join(", ")}) conflicts with your saved restrictions.`;
    }
  } else if (!evalResult.dietAllowed) {
    summary = `Incompatible with your ${options.diet} dietary preference (${dish.vegType}).`;
  } else if (recordedAllergens.length > 0) {
    summary = `Recorded allergens: ${recordedAllergens.join(", ")}. Full ingredient list is unavailable in the catalogue.`;
  } else {
    summary =
      "No allergens recorded in catalogue metadata; full ingredient list is unavailable.";
  }

  return {
    recordedAllergens,
    ingredientInfoStatus: "unavailable",
    allergenInfoStatus,
    dietCompatible: evalResult.dietAllowed,
    allergenSafe: evalResult.allergenSafe,
    matchedAllergens: evalResult.matchedAllergens,
    exclusionReasons: evalResult.reasons,
    summary,
  };
}

export interface RecommendationExplanation {
  reasons: string[];
  unavailableData: string[];
}

export function buildRecommendationExplanation(
  dish: GuardrailDishInput & { spiceLevel?: number | null },
  restaurant: { name: string; isOpen?: boolean | null; cuisine?: string | null },
  userProfile: { diet: DietType; allergens: string[]; budget?: number | null },
  requested?: { maxPrice?: number | null; minSpice?: number | null; cuisine?: string | null },
): RecommendationExplanation {
  const reasons: string[] = [];
  const unavailableData: string[] = [
    "Full ingredient breakdown is not provided in the restaurant catalogue.",
  ];

  const evalResult = evaluateDishGuardrails(dish, {
    diet: userProfile.diet,
    allergens: userProfile.allergens,
    maxBudget: requested?.maxPrice ?? userProfile.budget ?? null,
  });

  if (evalResult.dietAllowed) {
    reasons.push(`Matches your ${userProfile.diet} dietary preference`);
  }

  if (Array.isArray(dish.allergens)) {
    if (userProfile.allergens.length > 0 && evalResult.allergenSafe) {
      reasons.push(
        `No recorded conflict with your saved allergens (${userProfile.allergens.join(", ")})`,
      );
    } else if (dish.allergens.length === 0) {
      reasons.push("No allergens recorded in catalogue metadata");
    }
  } else {
    unavailableData.push("Allergen metadata is unavailable for this dish.");
  }

  const effectiveBudget = requested?.maxPrice ?? userProfile.budget;
  if (typeof effectiveBudget === "number" && dish.price <= effectiveBudget) {
    reasons.push(`Within your ₹${effectiveBudget} budget (₹${dish.price})`);
  }

  if (typeof dish.spiceLevel === "number") {
    if (typeof requested?.minSpice === "number" && dish.spiceLevel >= requested.minSpice) {
      reasons.push(
        `Spice level ${dish.spiceLevel}/5 matches your requested minimum (${requested.minSpice}/5)`,
      );
    } else {
      reasons.push(`Recorded spice level: ${dish.spiceLevel}/5`);
    }
  } else {
    unavailableData.push("Spice level is not recorded for this dish.");
  }

  if (restaurant.isOpen === true) {
    reasons.push(`Currently open at ${restaurant.name}`);
  } else if (restaurant.isOpen === false) {
    reasons.push(`${restaurant.name} is currently closed`);
  }

  if (
    requested?.cuisine &&
    restaurant.cuisine &&
    restaurant.cuisine.toLowerCase().includes(requested.cuisine.toLowerCase())
  ) {
    reasons.push(`Serves ${restaurant.cuisine} cuisine`);
  }

  return { reasons, unavailableData };
}
