import type { DietType, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notFound } from "../lib/errors";
import { calculateDeliveryEta, type EtaEstimate } from "../lib/geo";
import type { AuthenticatedUser } from "../middleware/auth";
import type {
  ListRestaurantsQuery,
  RestaurantMenuQuery,
} from "../schemas/restaurant.schema";
import { evaluateDishGuardrails } from "./guardrails.service";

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
      ...(query.maxSpice !== undefined
        ? { spiceLevel: { lte: query.maxSpice } }
        : {}),
      ...(query.maxPrice !== undefined ? { price: { lte: query.maxPrice } } : {}),
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
    },
    orderBy,
  });

  const respectProfile = query.respectProfile ?? Boolean(user);
  const onlySafe = query.onlySafe ?? false;
  const userCoords = await getUserDefaultCoords(user?.id);

  const items = dishes
    .map((dish) => {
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
      };
    })
    .filter((item) => (!onlySafe ? true : item.safety.safe));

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
  };
}
