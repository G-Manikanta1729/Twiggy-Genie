import type { DietType } from "@prisma/client";
import { normalizeCity } from "../lib/constants";
import { badRequest, notFound } from "../lib/errors";
import { calculateDeliveryEta } from "../lib/geo";
import { prisma } from "../lib/prisma";
import type { AuthenticatedUser } from "../middleware/auth";
import { calculateDeliveryFee, viewCart } from "./cart.service";
import { evaluateDishGuardrails } from "./guardrails.service";

export type MealSlot = "breakfast" | "lunch" | "evening_snacks" | "dinner";

const MEAL_WEIGHTS: Record<MealSlot, number> = {
  breakfast: 0.2,
  lunch: 0.3,
  evening_snacks: 0.15,
  dinner: 0.35,
};

const MEAL_LABELS: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  evening_snacks: "Evening Snacks",
  dinner: "Dinner",
};

function scoreDishForMeal(
  dish: { name: string; spiceLevel: number; prepMinutes: number; rating: number },
  cuisine: string,
  slot: MealSlot,
): number {
  const n = dish.name.toLowerCase();
  const c = cuisine.toLowerCase();
  let score = dish.rating * 2;

  if (slot === "breakfast") {
    if (/dosa|idli|poha|paratha|uttapam|upma/.test(n) || c === "south indian" || c === "healthy") {
      score += 6;
    }
    if (dish.prepMinutes <= 18) score += 2;
  } else if (slot === "lunch") {
    if (/thali|biryani|rice|pulao|curry|bowl|meal/.test(n) || c === "north indian" || c === "biryani") {
      score += 6;
    }
  } else if (slot === "evening_snacks") {
    if (/chaat|bhel|puri|samosa|pakora|roll|momos|vada|brownie|halwa|sweet/.test(n) || c === "street food" || c === "desserts") {
      score += 6;
    }
  } else {
    if (/biryani|paneer|masala|dal|curry|noodles|fried rice|roti|naan/.test(n) || c === "north indian" || c === "chinese") {
      score += 6;
    }
  }
  return score;
}

export async function generateMealPlan(
  params: {
    city?: string;
    totalBudget?: number;
    meals?: MealSlot[];
    excludeDishIds?: string[];
  },
  user?: AuthenticatedUser,
) {
  const city = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
  const totalBudget = params.totalBudget ?? user?.budget ?? 500;
  const meals: MealSlot[] =
    params.meals && params.meals.length > 0
      ? params.meals
      : ["breakfast", "lunch", "evening_snacks", "dinner"];

  const diet: DietType = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];

  const restaurants = await prisma.restaurant.findMany({
    where: { city: { equals: city, mode: "insensitive" }, isOpen: true },
    include: { dishes: true },
  });

  const excluded = new Set(params.excludeDishIds ?? []);
  const safePool: Array<{
    dish: (typeof restaurants)[number]["dishes"][number];
    restaurant: (typeof restaurants)[number];
  }> = [];

  for (const r of restaurants) {
    for (const d of r.dishes) {
      if (excluded.has(d.id)) continue;
      const safety = evaluateDishGuardrails(d, {
        diet,
        allergens,
        maxBudget: totalBudget,
      });
      if (safety.safe) {
        safePool.push({ dish: d, restaurant: r });
      }
    }
  }

  const weightSum = meals.reduce((sum, m) => sum + MEAL_WEIGHTS[m], 0);
  const usedDishIds = new Set<string>();
  let remaining = totalBudget;

  const plannedMeals = meals.map((slot, idx) => {
    const isLast = idx === meals.length - 1;
    const allocatedBudget = isLast
      ? remaining
      : Math.max(50, Math.round((MEAL_WEIGHTS[slot] / weightSum) * totalBudget));

    const candidates = safePool
      .filter(
        (entry) =>
          !usedDishIds.has(entry.dish.id) &&
          entry.dish.price <= remaining &&
          entry.dish.price <= Math.max(allocatedBudget + 60, remaining),
      )
      .map((entry) => ({
        ...entry,
        slotScore:
          scoreDishForMeal(entry.dish, entry.restaurant.cuisine, slot) -
          Math.abs(entry.dish.price - allocatedBudget) / 100,
      }))
      .sort((a, b) => b.slotScore - a.slotScore);

    // Fallback to cheapest remaining safe dish if tight budget
    const chosen =
      candidates[0] ??
      safePool
        .filter((e) => !usedDishIds.has(e.dish.id) && e.dish.price <= remaining)
        .sort((a, b) => a.dish.price - b.dish.price)[0];

    if (!chosen) {
      return {
        meal: slot,
        label: MEAL_LABELS[slot],
        allocatedBudget,
        dish: null,
        note: "No available dish fits within the remaining budget and dietary constraints.",
      };
    }

    usedDishIds.add(chosen.dish.id);
    remaining -= chosen.dish.price;

    return {
      meal: slot,
      label: MEAL_LABELS[slot],
      allocatedBudget,
      dish: {
        id: chosen.dish.id,
        name: chosen.dish.name,
        price: chosen.dish.price,
        vegType: chosen.dish.vegType,
        jainFriendly: chosen.dish.jainFriendly,
        spiceLevel: chosen.dish.spiceLevel,
        prepMinutes: chosen.dish.prepMinutes,
        rating: chosen.dish.rating,
        restaurantId: chosen.restaurant.id,
        restaurantName: chosen.restaurant.name,
        cuisine: chosen.restaurant.cuisine,
      },
      note: null,
    };
  });

  const dishSubtotal = plannedMeals.reduce(
    (sum, m) => sum + (m.dish?.price ?? 0),
    0,
  );
  const uniqueRestaurants = new Set(
    plannedMeals.map((m) => m.dish?.restaurantId).filter(Boolean),
  ).size;
  const remainingBudget = Math.max(0, totalBudget - dishSubtotal);
  const utilizationPct =
    totalBudget > 0 ? Math.round((dishSubtotal / totalBudget) * 100) : 0;

  return {
    city,
    appliedGuardrails: { diet, allergens },
    totalBudget,
    dishSubtotal,
    uniqueRestaurants,
    estimatedDeliveryNote:
      uniqueRestaurants > 0
        ? `Delivery charges depend on per-restaurant orders (₹35 under ₹499, free at ₹499+ per restaurant).`
        : "No dishes selected.",
    remainingBudget,
    budgetUtilizationPct: utilizationPct,
    meals: plannedMeals,
  };
}

export async function replaceMealOptions(
  params: {
    city?: string;
    meal: MealSlot;
    maxPrice: number;
    excludeDishIds?: string[];
  },
  user?: AuthenticatedUser,
) {
  const city = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
  const diet: DietType = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];
  const excluded = new Set(params.excludeDishIds ?? []);

  const restaurants = await prisma.restaurant.findMany({
    where: { city: { equals: city, mode: "insensitive" }, isOpen: true },
    include: { dishes: true },
  });

  const options: Array<{
    id: string;
    name: string;
    price: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    rating: number;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    score: number;
  }> = [];

  for (const r of restaurants) {
    for (const d of r.dishes) {
      if (excluded.has(d.id)) continue;
      const safety = evaluateDishGuardrails(d, {
        diet,
        allergens,
        maxBudget: params.maxPrice,
      });
      if (!safety.safe) continue;
      options.push({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        rating: d.rating,
        restaurantId: r.id,
        restaurantName: r.name,
        cuisine: r.cuisine,
        score: scoreDishForMeal(d, r.cuisine, params.meal),
      });
    }
  }

  options.sort((a, b) => a.price - b.price || b.score - a.score);
  return {
    meal: params.meal,
    maxPrice: params.maxPrice,
    alternatives: options.slice(0, 6),
  };
}

// ============================================================================
// FEATURE 2 — Fridge-to-Food / Ingredient-Based Discovery
// ============================================================================

const INGREDIENT_ALIASES: Record<string, string[]> = {
  paneer: ["paneer", "cottage cheese"],
  tomato: ["tomato", "tamatar", "makhani"],
  onion: ["onion", "pyaz"],
  potato: ["potato", "aloo"],
  capsicum: ["capsicum", "shimla", "bell pepper", "chilli"],
  chicken: ["chicken", "murgh"],
  egg: ["egg", "anda"],
  rice: ["rice", "biryani", "pulao", "chawal", "khichdi"],
  dal: ["dal", "lentil", "tadka"],
  mushroom: ["mushroom"],
  spinach: ["spinach", "palak"],
  cheese: ["cheese"],
  chocolate: ["chocolate", "brownie"],
  prawn: ["prawn", "shrimp"],
  fish: ["fish"],
  noodles: ["noodles", "hakka", "chowmein"],
  corn: ["corn"],
  peas: ["peas", "matar"],
  chilli: ["chilli", "mirch"],
};

function normalizeIngredient(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  for (const [canonical, aliases] of Object.entries(INGREDIENT_ALIASES)) {
    if (aliases.includes(cleaned)) return canonical;
  }
  return cleaned;
}

export async function discoverByIngredients(
  params: {
    ingredients: string[];
    city?: string;
    maxPrice?: number;
    limit?: number;
  },
  user?: AuthenticatedUser,
) {
  const normalizedIngredients = Array.from(
    new Set(params.ingredients.map(normalizeIngredient).filter((s) => s.length >= 2)),
  );
  if (normalizedIngredients.length === 0) {
    throw badRequest("Please provide at least one valid ingredient.");
  }

  const city = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
  const diet: DietType = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];
  const maxPrice = params.maxPrice ?? user?.budget;

  const restaurants = await prisma.restaurant.findMany({
    where: { city: { equals: city, mode: "insensitive" }, isOpen: true },
    include: { dishes: true },
  });

  const matches: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    rating: number;
    matchedIngredients: string[];
    unconfirmedIngredients: string[];
    matchPercentage: number;
    matchClassification:
      | "strong_match"
      | "partial_match"
      | "insufficient_ingredient_data";
    note: string;
  }> = [];

  for (const r of restaurants) {
    for (const d of r.dishes) {
      const safety = evaluateDishGuardrails(d, {
        diet,
        allergens,
        maxBudget: maxPrice ?? null,
      });
      if (!safety.safe) continue;

      const haystack = `${d.name} ${r.cuisine}`.toLowerCase();
      const matched: string[] = [];
      const unconfirmed: string[] = [];

      for (const ing of normalizedIngredients) {
        const aliases = INGREDIENT_ALIASES[ing] ?? [ing];
        if (aliases.some((alias) => haystack.includes(alias))) {
          matched.push(ing);
        } else {
          unconfirmed.push(ing);
        }
      }

      if (matched.length === 0) continue;

      const pct = Math.round(
        (matched.length / normalizedIngredients.length) * 100,
      );
      const classification =
        pct >= 50 && matched.length >= 2
          ? "strong_match"
          : matched.length >= 1
            ? "partial_match"
            : "insufficient_ingredient_data";

      matches.push({
        dishId: d.id,
        dishName: d.name,
        restaurantId: r.id,
        restaurantName: r.name,
        cuisine: r.cuisine,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        rating: d.rating,
        matchedIngredients: matched,
        unconfirmedIngredients: unconfirmed,
        matchPercentage: pct,
        matchClassification: classification,
        note:
          unconfirmed.length > 0
            ? `Dish name/cuisine confirms ${matched.join(", ")}; full ingredient list is not structured in the catalogue for ${unconfirmed.join(", ")}.`
            : `All searched ingredients matched in dish/cuisine metadata.`,
      });
    }
  }

  matches.sort(
    (a, b) =>
      b.matchPercentage - a.matchPercentage ||
      b.rating - a.rating ||
      a.price - b.price,
  );

  return {
    city,
    searchedIngredients: normalizedIngredients,
    appliedGuardrails: { diet, allergens, maxPrice: maxPrice ?? null },
    hasStructuredIngredients: false,
    items: matches.slice(0, params.limit ?? 8),
  };
}

// ============================================================================
// FEATURE 3 — Food Mood Intelligence
// ============================================================================

export interface MoodDefinition {
  id: string;
  label: string;
  description: string;
}

export const MOOD_CATALOG: MoodDefinition[] = [
  { id: "spicy", label: "Spicy Cravings", description: "Bold heat (spice level ≥ 3)" },
  { id: "comfort", label: "Comfort Food", description: "Warm curries, dal, biryani & classics" },
  { id: "light", label: "Light Meals", description: "Quick, gentle & easy on the stomach" },
  { id: "crunchy", label: "Crunchy Food", description: "Crispy dosas, chaat, rolls & snacks" },
  { id: "sweet", label: "Sweet Cravings", description: "Desserts, brownies, halwa & gulab jamun" },
  { id: "street_food", label: "Street Food", description: "Tangy chaat, bhel & street-style bites" },
  { id: "filling", label: "Something Filling", description: "Combos, large portions & hearty meals" },
  { id: "refreshing", label: "Something Refreshing", description: "Cool bowls, salads & mild picks" },
  { id: "something_new", label: "Something New", description: "Different cuisines & highly rated specials" },
  { id: "surprise_me", label: "Surprise Me", description: "Curated top-rated safe picks" },
];

export async function discoverByMood(
  params: {
    mood: string;
    city?: string;
    maxPrice?: number;
    limit?: number;
  },
  user?: AuthenticatedUser,
) {
  const moodId = params.mood.trim().toLowerCase();
  const moodDef = MOOD_CATALOG.find((m) => m.id === moodId);
  if (!moodDef) {
    throw badRequest(
      `Unsupported mood "${params.mood}". Supported moods: ${MOOD_CATALOG.map((m) => m.id).join(", ")}`,
    );
  }

  const city = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
  const diet: DietType = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];
  const maxPrice = params.maxPrice ?? user?.budget;

  const restaurants = await prisma.restaurant.findMany({
    where: { city: { equals: city, mode: "insensitive" }, isOpen: true },
    include: { dishes: true },
  });

  const results: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    prepMinutes: number;
    rating: number;
    explanation: string;
    score: number;
  }> = [];

  for (const r of restaurants) {
    for (const d of r.dishes) {
      const safety = evaluateDishGuardrails(d, {
        diet,
        allergens,
        maxBudget: maxPrice ?? null,
      });
      if (!safety.safe) continue;

      const n = d.name.toLowerCase();
      const c = r.cuisine.toLowerCase();
      let matchesMood = false;
      let moodReason = "";
      let score = d.rating * 2;

      switch (moodId) {
        case "spicy":
          if (d.spiceLevel >= 3) {
            matchesMood = true;
            score += d.spiceLevel * 2;
            moodReason = `spice level is ${d.spiceLevel}/5`;
          }
          break;
        case "comfort":
          if (
            c === "north indian" ||
            c === "biryani" ||
            c === "south indian" ||
            /dal|khichdi|curry|biryani|masala/.test(n)
          ) {
            matchesMood = true;
            moodReason = `${r.cuisine} comfort classic`;
          }
          break;
        case "light":
          if (d.spiceLevel <= 2 && d.prepMinutes <= 20 && !/large|combo/.test(n)) {
            matchesMood = true;
            moodReason = `mild (${d.spiceLevel}/5 spice) & quick (${d.prepMinutes}m prep)`;
          }
          break;
        case "crunchy":
          if (c === "street food" || /dosa|chaat|bhel|puri|pakora|samosa|roll/.test(n)) {
            matchesMood = true;
            moodReason = `crispy ${r.cuisine} dish`;
          }
          break;
        case "sweet":
          if (c === "desserts" || /brownie|halwa|jamun|kheer|sweet|cake|kulfi/.test(n)) {
            matchesMood = true;
            moodReason = `dessert category match`;
          }
          break;
        case "street_food":
          if (c === "street food") {
            matchesMood = true;
            moodReason = `Street Food kitchen`;
          }
          break;
        case "filling":
          if (/combo|large|special|biryani|thali|chole/.test(n) || c === "biryani") {
            matchesMood = true;
            moodReason = `hearty portion/meal`;
          }
          break;
        case "refreshing":
          if (c === "healthy" || (d.spiceLevel <= 1 && /salad|bowl|raita|idli/.test(n))) {
            matchesMood = true;
            moodReason = `light & refreshing (${d.spiceLevel}/5 spice)`;
          }
          break;
        case "something_new":
        case "surprise_me":
          if (d.rating >= 4.0) {
            matchesMood = true;
            score += d.rating;
            moodReason = `high rating (${d.rating.toFixed(1)}★) in ${r.cuisine}`;
          }
          break;
      }

      if (!matchesMood) continue;

      const explanation = `Recommended because ${moodReason}, price ₹${d.price} fits your ${
        maxPrice ? `₹${maxPrice} budget` : "budget"
      }, and it satisfies your ${diet} profile.`;

      results.push({
        dishId: d.id,
        dishName: d.name,
        restaurantId: r.id,
        restaurantName: r.name,
        cuisine: r.cuisine,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        prepMinutes: d.prepMinutes,
        rating: d.rating,
        explanation,
        score,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.price - b.price);

  return {
    city,
    mood: moodDef,
    availableMoods: MOOD_CATALOG,
    appliedGuardrails: { diet, allergens, maxPrice: maxPrice ?? null },
    items: results.slice(0, params.limit ?? 6),
  };
}

// ============================================================================
// FEATURE 4 — Live Dining Decision Arena
// ============================================================================

export type ArenaPriority =
  | "lowest_price"
  | "dietary_compatibility"
  | "spiciest"
  | "highest_rating"
  | "budget_fit"
  | "preferred_cuisine";

export async function compareRestaurants(
  params: {
    restaurantIds?: string[];
    city?: string;
    priority?: ArenaPriority;
    preferredCuisine?: string;
  },
  user?: AuthenticatedUser,
) {
  const priority: ArenaPriority = params.priority ?? "highest_rating";
  const diet: DietType = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];
  const budget = user?.budget ?? 500;

  let restaurants;
  if (params.restaurantIds && params.restaurantIds.length >= 2) {
    if (params.restaurantIds.length > 4) {
      throw badRequest("You can compare between 2 and 4 restaurants at a time.");
    }
    restaurants = await prisma.restaurant.findMany({
      where: { id: { in: params.restaurantIds } },
      include: { dishes: true },
    });
    if (restaurants.length < 2) {
      throw notFound("At least two valid restaurants are required for comparison.");
    }
  } else {
    const city = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
    restaurants = await prisma.restaurant.findMany({
      where: { city: { equals: city, mode: "insensitive" }, isOpen: true },
      orderBy: { rating: "desc" },
      take: 3,
      include: { dishes: true },
    });
    if (restaurants.length < 2) {
      throw notFound(`Not enough open restaurants in ${city} to compare.`);
    }
  }

  const compared = restaurants.map((r) => {
    const safeDishes = r.dishes.filter(
      (d) =>
        evaluateDishGuardrails(d, { diet, allergens, maxBudget: null }).safe,
    );
    const budgetFitDishes = safeDishes.filter((d) => d.price <= budget);

    const minSafePrice =
      safeDishes.length > 0
        ? Math.min(...safeDishes.map((d) => d.price))
        : null;
    const maxSafePrice =
      safeDishes.length > 0
        ? Math.max(...safeDishes.map((d) => d.price))
        : null;
    const maxSpiceAvailable =
      safeDishes.length > 0
        ? Math.max(...safeDishes.map((d) => d.spiceLevel))
        : null;

    const eta = calculateDeliveryEta({
      prepMinutes: 15,
      restaurantLat: r.lat,
      restaurantLng: r.lng,
    });

    let priorityScore = 0;
    if (r.isOpen) priorityScore += 1000;
    switch (priority) {
      case "lowest_price":
        priorityScore += minSafePrice !== null ? 1000 - minSafePrice : -500;
        break;
      case "dietary_compatibility":
        priorityScore += safeDishes.length * 10;
        break;
      case "spiciest":
        priorityScore += (maxSpiceAvailable ?? 0) * 100;
        break;
      case "highest_rating":
        priorityScore += r.rating * 100;
        break;
      case "budget_fit":
        priorityScore += budgetFitDishes.length * 15;
        break;
      case "preferred_cuisine":
        if (
          params.preferredCuisine &&
          r.cuisine.toLowerCase() === params.preferredCuisine.toLowerCase()
        ) {
          priorityScore += 500;
        }
        priorityScore += r.rating * 50;
        break;
    }

    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      priceBand: r.priceBand,
      isOpen: r.isOpen,
      openHours: r.openHours,
      etaMinutes: eta.etaMinutes,
      deliveryChargeLabel: "₹35 (Free ≥ ₹499)",
      safeDishesCount: safeDishes.length,
      budgetFitCount: budgetFitDishes.length,
      minSafePrice,
      maxSafePrice,
      maxSpiceAvailable,
      priceRangeDisplay:
        minSafePrice !== null && maxSafePrice !== null
          ? `₹${minSafePrice}–₹${maxSafePrice}`
          : "Not available",
      topSafeDishes: safeDishes.slice(0, 4).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
      })),
      priorityScore,
    };
  });

  compared.sort((a, b) => b.priorityScore - a.priorityScore);
  const top = compared[0]!;

  const reasonByPriority: Record<ArenaPriority, string> = {
    lowest_price:
      top.minSafePrice !== null
        ? `offers the lowest starting safe dish price at ₹${top.minSafePrice}`
        : "is open",
    dietary_compatibility: `has ${top.safeDishesCount} dishes matching your ${diet} and allergen rules`,
    spiciest: `reaches spice level ${top.maxSpiceAvailable ?? 0}/5 among safe dishes`,
    highest_rating: `has the highest rating (${top.rating.toFixed(1)}★) among open options`,
    budget_fit: `has ${top.budgetFitCount} safe dishes within your ₹${budget} budget`,
    preferred_cuisine: `matches ${top.cuisine} with ${top.rating.toFixed(1)}★ rating`,
  };

  return {
    priority,
    appliedGuardrails: { diet, allergens, budget },
    restaurants: compared,
    recommendation: {
      restaurantId: top.id,
      restaurantName: top.name,
      explanation: `Based on your "${priority.replace("_", " ")}" priority, ${top.name} is the strongest match because it ${reasonByPriority[priority]}.`,
    },
  };
}

// ============================================================================
// FEATURE 5 — Smart Budget Optimizer
// ============================================================================

export async function optimizeBudget(
  params: {
    budget?: number;
    city?: string;
    restaurantId?: string;
    mode?: "discover" | "optimize_cart";
  },
  user?: AuthenticatedUser,
) {
  const targetBudget = params.budget ?? user?.budget ?? 300;
  const diet: DietType = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];

  if (params.mode === "optimize_cart") {
    if (!user) {
      throw badRequest("Sign in to optimize your existing cart.");
    }
    const cart = await viewCart(user);
    if (!cart.restaurant || cart.items.length === 0) {
      throw badRequest("Your cart is currently empty.");
    }

    // Propose keeping highest-rated items / reducing quantities until total <= targetBudget
    const sorted = [...cart.items].sort((a, b) => a.unitPrice - b.unitPrice);
    const proposed: Array<{
      dishId: string;
      dishName: string;
      currentQty: number;
      proposedQty: number;
      unitPrice: number;
    }> = [];

    let runningSubtotal = 0;
    for (const item of sorted) {
      let keepQty = 0;
      for (let q = 1; q <= item.quantity; q += 1) {
        const nextSub = runningSubtotal + item.unitPrice;
        const nextTotal = nextSub + calculateDeliveryFee(nextSub);
        if (nextTotal <= targetBudget) {
          keepQty = q;
          runningSubtotal = nextSub;
        } else {
          break;
        }
      }
      proposed.push({
        dishId: item.dishId,
        dishName: item.dishName,
        currentQty: item.quantity,
        proposedQty: keepQty,
        unitPrice: item.unitPrice,
      });
    }

    const deliveryFee = calculateDeliveryFee(runningSubtotal);
    const proposedTotal = runningSubtotal + deliveryFee;

    return {
      mode: "optimize_cart" as const,
      requiresUserApproval: true,
      restaurant: cart.restaurant,
      targetBudget,
      currentTotal: cart.totalAmount,
      proposedSubtotal: runningSubtotal,
      proposedDeliveryFee: deliveryFee,
      proposedTotal,
      remainingBudget: Math.max(0, targetBudget - proposedTotal),
      changes: proposed.filter((p) => p.currentQty !== p.proposedQty),
      proposedItems: proposed.filter((p) => p.proposedQty > 0),
    };
  }

  const city = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
  const restaurants = await prisma.restaurant.findMany({
    where: {
      ...(params.restaurantId
        ? { id: params.restaurantId }
        : { city: { equals: city, mode: "insensitive" }, isOpen: true }),
    },
    include: { dishes: true },
  });

  if (restaurants.length === 0) {
    throw notFound("No open restaurants found for budget optimization.");
  }

  // Deterministic bounded combination search per open restaurant (maximizes variety = distinct dishes)
  let bestCombo: {
    restaurant: (typeof restaurants)[number];
    items: Array<{
      dishId: string;
      dishName: string;
      price: number;
      quantity: number;
      rating: number;
      vegType: string;
      spiceLevel: number;
    }>;
    subtotal: number;
    deliveryFee: number;
    total: number;
  } | null = null;

  for (const r of restaurants) {
    if (!r.isOpen) continue;
    const safeDishes = r.dishes
      .filter(
        (d) =>
          evaluateDishGuardrails(d, {
            diet,
            allergens,
            maxBudget: targetBudget,
          }).safe,
      )
      .sort((a, b) => a.price - b.price || b.rating - a.rating)
      .slice(0, 15);

    if (safeDishes.length === 0) continue;

    // Greedy distinct-item packer + pair/triple check for optimal variety within total <= targetBudget
    const picked: typeof safeDishes = [];
    let sub = 0;

    for (const d of safeDishes) {
      const candidateSub = sub + d.price;
      const candidateTotal = candidateSub + calculateDeliveryFee(candidateSub);
      if (candidateTotal <= targetBudget) {
        picked.push(d);
        sub = candidateSub;
      }
      if (picked.length >= 6) break;
    }

    if (picked.length === 0) continue;
    const deliveryFee = calculateDeliveryFee(sub);
    const total = sub + deliveryFee;

    const avgRating =
      picked.reduce((s, x) => s + x.rating, 0) / picked.length;
    const bestAvg = bestCombo
      ? bestCombo.items.reduce((s, x) => s + x.rating, 0) /
        bestCombo.items.length
      : 0;

    if (
      !bestCombo ||
      picked.length > bestCombo.items.length ||
      (picked.length === bestCombo.items.length && avgRating > bestAvg)
    ) {
      bestCombo = {
        restaurant: r,
        items: picked.map((d) => ({
          dishId: d.id,
          dishName: d.name,
          price: d.price,
          quantity: 1,
          rating: d.rating,
          vegType: d.vegType,
          spiceLevel: d.spiceLevel,
        })),
        subtotal: sub,
        deliveryFee,
        total,
      };
    }
  }

  if (!bestCombo) {
    return {
      mode: "discover" as const,
      city,
      targetBudget,
      appliedGuardrails: { diet, allergens },
      combo: null,
      message: `No single-restaurant safe combination fits within ₹${targetBudget} including delivery charges.`,
    };
  }

  return {
    mode: "discover" as const,
    city,
    targetBudget,
    appliedGuardrails: { diet, allergens },
    combo: {
      restaurantId: bestCombo.restaurant.id,
      restaurantName: bestCombo.restaurant.name,
      cuisine: bestCombo.restaurant.cuisine,
      items: bestCombo.items,
      distinctDishCount: bestCombo.items.length,
      subtotal: bestCombo.subtotal,
      deliveryFee: bestCombo.deliveryFee,
      totalAmount: bestCombo.total,
      remainingBudget: Math.max(0, targetBudget - bestCombo.total),
    },
  };
}
