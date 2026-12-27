import type { DietType, Prisma, VegType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notFound } from "../lib/errors";
import { calculateDeliveryEta, type EtaEstimate } from "../lib/geo";
import type { AuthenticatedUser } from "../middleware/auth";
import type {
  ListRestaurantsQuery,
  RestaurantMenuQuery,
} from "../schemas/restaurant.schema";
import {
  buildDishTransparency,
  buildRecommendationExplanation,
  evaluateDishGuardrails,
} from "./guardrails.service";

const DEFAULT_PREP_FOR_LISTING = 15;

async function getUserDefaultCoords(
  userId?: string,
): Promise<{ lat: number | null; lng: number | null }> {
  if (!userId) return { lat: null, lng: null };
  const addr = await prisma.address.findFirst({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    select: { lat: true, lng: true },
  });
  return { lat: addr?.lat ?? null, lng: addr?.lng ?? null };
}

export interface RestaurantCardDto {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  eta: EtaEstimate;
  totalDishes: number;
  safeDishesCount: number;
  minDishPrice: number | null;
}

export type DishDiscoveryStatus =
  | "SAFE_MATCH_FOUND"
  | "BLOCKED_BY_GUARDRAILS"
  | "UNKNOWN_ALLERGEN_DATA"
  | "NOT_FOUND";

export interface SafeDishSummary {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  price: number;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
}

export interface DishDiscoveryReport {
  query: string;
  status: DishDiscoveryStatus;
  safeMatches: SafeDishSummary[];
  blockedCount: number;
  unknownAllergenCount: number;
  conflictReasons: string[];
  safeAlternatives: SafeDishSummary[];
}

interface CatalogueDishCandidate {
  id: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[] | null | undefined;
  price: number;
  rating: number;
}

function tokenizeQuery(queryText: string): string[] {
  return queryText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

export function classifyDishDiscovery(
  queryText: string,
  candidates: CatalogueDishCandidate[],
  profile: {
    diet: DietType;
    allergens: string[];
    maxBudget?: number | null;
  },
): DishDiscoveryReport {
  const normalizedQ = queryText.trim().toLowerCase();
  const tokens = tokenizeQuery(queryText);

  const matching = candidates.filter((d) => {
    const lowerName = d.name.toLowerCase();
    if (!normalizedQ) return false;
    if (lowerName.includes(normalizedQ)) return true;
    return tokens.length > 0 && tokens.every((t) => lowerName.includes(t));
  });

  const safeMatches: SafeDishSummary[] = [];
  let blockedCount = 0;
  let unknownAllergenCount = 0;
  const reasonSet = new Set<string>();

  for (const dish of matching) {
    const safety = evaluateDishGuardrails(dish, profile);
    const transparency = buildDishTransparency(dish, profile);
    if (safety.safe) {
      safeMatches.push({
        dishId: dish.id,
        name: dish.name,
        restaurantId: dish.restaurantId,
        restaurantName: dish.restaurantName,
        price: dish.price,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
      });
    } else {
      blockedCount += 1;
      if (transparency.allergenInfoStatus === "unavailable") {
        unknownAllergenCount += 1;
      }
      for (const r of safety.reasons) {
        reasonSet.add(r);
      }
    }
  }

  let status: DishDiscoveryStatus;
  if (safeMatches.length > 0) {
    status = "SAFE_MATCH_FOUND";
  } else if (unknownAllergenCount > 0 && blockedCount === unknownAllergenCount) {
    status = "UNKNOWN_ALLERGEN_DATA";
  } else if (blockedCount > 0) {
    status = "BLOCKED_BY_GUARDRAILS";
  } else {
    status = "NOT_FOUND";
  }

  // Only provide verified safe alternatives when no safe exact match was found
  const safeAlternatives: SafeDishSummary[] = [];
  if (safeMatches.length === 0) {
    const safePool = candidates
      .filter((d) => evaluateDishGuardrails(d, profile).safe)
      .sort((a, b) => {
        const aTokenHits = tokens.filter((t) =>
          a.name.toLowerCase().includes(t),
        ).length;
        const bTokenHits = tokens.filter((t) =>
          b.name.toLowerCase().includes(t),
        ).length;
        if (bTokenHits !== aTokenHits) return bTokenHits - aTokenHits;
        return b.rating - a.rating;
      });

    for (const d of safePool.slice(0, 6)) {
      safeAlternatives.push({
        dishId: d.id,
        name: d.name,
        restaurantId: d.restaurantId,
        restaurantName: d.restaurantName,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
      });
    }
  }

  return {
    query: queryText,
    status,
    safeMatches: safeMatches.slice(0, 8),
    blockedCount,
    unknownAllergenCount,
    conflictReasons: Array.from(reasonSet),
    safeAlternatives,
  };
}

export async function discoverMatchingDishesInCatalogue(
  queryText: string,
  options: {
    city?: string;
    restaurantId?: string;
    onlyOpen?: boolean;
    vegOnly?: boolean;
    jainOnly?: boolean;
    maxPrice?: number | null;
    user?: AuthenticatedUser;
  },
): Promise<DishDiscoveryReport> {
  const effectiveDiet: DietType = options.jainOnly
    ? "jain"
    : options.vegOnly
      ? "veg"
      : options.user?.diet ?? "nonveg";
  const effectiveAllergens = options.user?.allergens ?? [];
  const effectiveBudget =
    options.maxPrice ?? options.user?.budget ?? null;

  const dishes = await prisma.dish.findMany({
    where: {
      ...(options.restaurantId ? { restaurantId: options.restaurantId } : {}),
      restaurant: {
        ...(options.onlyOpen !== false ? { isOpen: true } : {}),
        ...(options.city
          ? { city: { equals: options.city, mode: "insensitive" } }
          : {}),
      },
    },
    include: {
      restaurant: {
        select: { name: true },
      },
    },
    orderBy: { rating: "desc" },
  });

  const candidates: CatalogueDishCandidate[] = dishes.map((d) => ({
    id: d.id,
    name: d.name,
    restaurantId: d.restaurantId,
    restaurantName: d.restaurant.name,
    vegType: d.vegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: d.allergens,
    price: d.price,
    rating: d.rating,
  }));

  return classifyDishDiscovery(queryText, candidates, {
    diet: effectiveDiet,
    allergens: effectiveAllergens,
    maxBudget: effectiveBudget,
  });
}

export async function getDiscoveryMetadata() {
  const [citiesRaw, cuisinesRaw] = await Promise.all([
    prisma.restaurant.findMany({
      distinct: ["city"],
      select: { city: true },
      orderBy: { city: "asc" },
    }),
    prisma.restaurant.findMany({
      distinct: ["cuisine"],
      select: { cuisine: true },
      orderBy: { cuisine: "asc" },
    }),
  ]);

  return {
    cities: citiesRaw.map((c) => c.city),
    cuisines: cuisinesRaw.map((c) => c.cuisine),
  };
}

export async function listRestaurants(
  query: ListRestaurantsQuery,
  user?: AuthenticatedUser,
) {
  const respectProfile = query.respectProfile ?? Boolean(user);
  const effectiveCity =
    query.city && query.city.toLowerCase() !== "all"
      ? query.city
      : undefined;

  const where: Prisma.RestaurantWhereInput = {
    ...(effectiveCity
      ? { city: { equals: effectiveCity, mode: "insensitive" } }
      : {}),
    ...(query.cuisine && query.cuisine.toLowerCase() !== "all"
      ? { cuisine: { equals: query.cuisine, mode: "insensitive" } }
      : {}),
    ...(query.minRating !== undefined
      ? { rating: { gte: query.minRating } }
      : {}),
    ...(query.onlyOpen ? { isOpen: true } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { cuisine: { contains: query.q, mode: "insensitive" } },
            { city: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  let orderBy: Prisma.RestaurantOrderByWithRelationInput = { rating: "desc" };
  if (query.sortBy === "price_asc") orderBy = { priceBand: "asc" };
  if (query.sortBy === "price_desc") orderBy = { priceBand: "desc" };
  if (query.sortBy === "name_asc") orderBy = { name: "asc" };

  const [restaurants, userCoords] = await Promise.all([
    prisma.restaurant.findMany({
      where,
      orderBy,
      include: {
        dishes: {
          select: {
            id: true,
            name: true,
            vegType: true,
            jainFriendly: true,
            allergens: true,
            price: true,
            prepMinutes: true,
          },
        },
      },
    }),
    getUserDefaultCoords(user?.id),
  ]);

  const activeDiet: DietType | null = query.jainOnly
    ? "jain"
    : query.vegOnly
      ? "veg"
      : respectProfile && user
        ? user.diet
        : null;
  const activeAllergens = respectProfile && user ? user.allergens : [];
  const activeMaxPrice =
    query.maxPrice ?? (respectProfile && user ? user.budget : undefined);

  const enriched: RestaurantCardDto[] = [];

  for (const r of restaurants) {
    const safeDishes = r.dishes.filter((d) => {
      if (!activeDiet && activeAllergens.length === 0 && !activeMaxPrice) {
        return true;
      }
      const evalResult = evaluateDishGuardrails(d, {
        diet: activeDiet ?? "nonveg",
        allergens: activeAllergens,
        maxBudget: activeMaxPrice ?? null,
      });
      return evalResult.safe;
    });

    // If user applied explicit dish-level filters, require at least 1 matching dish
    if (
      (query.maxPrice !== undefined || query.vegOnly || query.jainOnly) &&
      safeDishes.length === 0
    ) {
      continue;
    }

    const avgPrep =
      safeDishes.length > 0
        ? Math.round(
            safeDishes.reduce((sum, d) => sum + d.prepMinutes, 0) /
              safeDishes.length,
          )
        : DEFAULT_PREP_FOR_LISTING;

    const minDishPrice =
      safeDishes.length > 0
        ? Math.min(...safeDishes.map((d) => d.price))
        : r.dishes.length > 0
          ? Math.min(...r.dishes.map((d) => d.price))
          : null;

    enriched.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      eta: calculateDeliveryEta({
        prepMinutes: avgPrep,
        restaurantLat: r.lat,
        restaurantLng: r.lng,
        userLat: userCoords.lat,
        userLng: userCoords.lng,
      }),
      totalDishes: r.dishes.length,
      safeDishesCount: safeDishes.length,
      minDishPrice,
    });
  }

  const total = enriched.length;
  const totalPages = Math.max(1, Math.ceil(total / query.limit));
  const safePage = Math.min(query.page, totalPages);
  const start = (safePage - 1) * query.limit;
  const items = enriched.slice(start, start + query.limit);

  const dishDiscovery = query.q
    ? await discoverMatchingDishesInCatalogue(query.q, {
        city: effectiveCity,
        onlyOpen: query.onlyOpen ?? true,
        vegOnly: query.vegOnly,
        jainOnly: query.jainOnly,
        maxPrice: activeMaxPrice ?? null,
        user: respectProfile ? user : undefined,
      })
    : undefined;

  return {
    items,
    pagination: {
      page: safePage,
      limit: query.limit,
      total,
      totalPages,
    },
    appliedProfile:
      respectProfile && user
        ? {
            diet: user.diet,
            allergens: user.allergens,
            budget: user.budget,
            city: user.city,
          }
        : null,
    ...(dishDiscovery ? { dishDiscovery } : {}),
  };
}

export async function getRestaurantById(
  restaurantId: string,
  user?: AuthenticatedUser,
) {
  const [restaurant, userCoords] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: {
        _count: { select: { dishes: true } },
      },
    }),
    getUserDefaultCoords(user?.id),
  ]);

  if (!restaurant) {
    throw notFound(`Restaurant ${restaurantId} not found`);
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: restaurant.description,
      lat: restaurant.lat,
      lng: restaurant.lng,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
      totalDishes: restaurant._count.dishes,
      eta: calculateDeliveryEta({
        prepMinutes: DEFAULT_PREP_FOR_LISTING,
        restaurantLat: restaurant.lat,
        restaurantLng: restaurant.lng,
        userLat: userCoords.lat,
        userLng: userCoords.lng,
      }),
    },
  };
}

export async function getRestaurantMenu(
  restaurantId: string,
  query: RestaurantMenuQuery,
  user?: AuthenticatedUser,
) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });

  if (!restaurant) {
    throw notFound(`Restaurant ${restaurantId} not found`);
  }

  let orderBy: Prisma.DishOrderByWithRelationInput = { rating: "desc" };
  if (query.sortBy === "price_asc") orderBy = { price: "asc" };
  if (query.sortBy === "price_desc") orderBy = { price: "desc" };
  if (query.sortBy === "spice_asc") orderBy = { spiceLevel: "asc" };

  const dishes = await prisma.dish.findMany({
    where: {
      restaurantId,
      ...(query.vegType ? { vegType: query.vegType } : {}),
      ...(query.jainOnly ? { jainFriendly: true, vegType: "veg" } : {}),
      ...(query.minSpice !== undefined || query.maxSpice !== undefined
        ? {
            spiceLevel: {
              ...(query.minSpice !== undefined ? { gte: query.minSpice } : {}),
              ...(query.maxSpice !== undefined ? { lte: query.maxSpice } : {}),
            },
          }
        : {}),
      ...(query.maxPrice !== undefined ? { price: { lte: query.maxPrice } } : {}),
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
    },
    orderBy,
  });

  const respectProfile = query.respectProfile ?? Boolean(user);
  const onlySafe = query.onlySafe ?? false;
  const userCoords = await getUserDefaultCoords(user?.id);

  const evaluated = dishes.map((dish) => {
      const safety =
        respectProfile && user
          ? evaluateDishGuardrails(dish, {
              diet: user.diet,
              allergens: user.allergens,
              maxBudget: query.maxPrice ?? user.budget,
            })
          : {
              safe: true,
              dietAllowed: true,
              allergenSafe: true,
              withinBudget: true,
              matchedAllergens: [] as string[],
              reasons: [] as string[],
            };

      const effectiveDiet = respectProfile && user ? user.diet : "nonveg";
      const effectiveAllergens = respectProfile && user ? user.allergens : [];
      const effectiveBudget =
        query.maxPrice ?? (respectProfile && user ? user.budget : null);

      const transparency = buildDishTransparency(dish, {
        diet: effectiveDiet,
        allergens: effectiveAllergens,
        maxBudget: effectiveBudget,
      });

      const whyRecommended = buildRecommendationExplanation(
        dish,
        restaurant,
        {
          diet: effectiveDiet,
          allergens: effectiveAllergens,
          budget: effectiveBudget,
        },
        {
          maxPrice: query.maxPrice ?? null,
          minSpice: query.minSpice ?? null,
          cuisine: restaurant.cuisine,
        },
      );

      return {
        id: dish.id,
        restaurantId: dish.restaurantId,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens,
        price: dish.price,
        prepMinutes: dish.prepMinutes,
        rating: dish.rating,
        eta: calculateDeliveryEta({
          prepMinutes: dish.prepMinutes,
          restaurantLat: restaurant.lat,
          restaurantLng: restaurant.lng,
          userLat: userCoords.lat,
          userLng: userCoords.lng,
        }),
        safety,
        transparency,
        whyRecommended,
      };
    });

  const items = evaluated.filter((item) => (!onlySafe ? true : item.safety.safe));
  const blockedItems = evaluated.filter((item) => !item.safety.safe);
  const unknownAllergenCount = blockedItems.filter(
    (item) => item.transparency.allergenInfoStatus === "unavailable",
  ).length;
  const blockedReasonSet = new Set<string>();
  for (const b of blockedItems) {
    for (const r of b.safety.reasons) {
      blockedReasonSet.add(r);
    }
  }

  const blockedSummary =
    blockedItems.length > 0
      ? {
          blockedCount: blockedItems.length,
          unknownAllergenCount,
          conflictReasons: Array.from(blockedReasonSet),
          status:
            items.length > 0
              ? ("SAFE_MATCH_FOUND" as const)
              : unknownAllergenCount === blockedItems.length
                ? ("UNKNOWN_ALLERGEN_DATA" as const)
                : ("BLOCKED_BY_GUARDRAILS" as const),
        }
      : null;

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: restaurant.description,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
    },
    items,
    totalCount: items.length,
    appliedProfile:
      respectProfile && user
        ? {
            diet: user.diet,
            allergens: user.allergens,
            budget: user.budget,
          }
        : null,
    ...(blockedSummary ? { blockedSummary } : {}),
  };
}
