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
