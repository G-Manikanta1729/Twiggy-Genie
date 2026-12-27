import type { AuthenticatedUser } from "../middleware/auth";
import { normalizeCity } from "../lib/constants";
import { prisma } from "../lib/prisma";
import { evaluateDishGuardrails } from "./guardrails.service";

export type TimePeriod = "morning" | "afternoon" | "evening" | "night";
export type WeatherCondition = "rainy" | "hot" | "cold" | "pleasant";

interface CityCoords {
  lat: number;
  lng: number;
}

const CITY_COORDS: Record<string, CityCoords> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export interface WeatherInfo {
  city: string;
  temperatureC: number;
  weatherCode: number;
  condition: WeatherCondition;
  label: string;
  source: "open-meteo";
  locationSource: "address_coordinates" | "city_fallback";
}

const weatherCache = new Map<
  string,
  { expiresAt: number; data: WeatherInfo | null }
>();

export function resetWeatherCacheForTests(): void {
  weatherCache.clear();
}

export function buildWeatherInsight(
  weather: WeatherInfo,
  period: TimePeriod,
): string {
  const periodWord =
    period === "morning"
      ? "morning"
      : period === "afternoon"
        ? "afternoon"
        : period === "evening"
          ? "evening"
          : "night";

  switch (weather.condition) {
    case "rainy":
      return `Rainy ${periodWord} — warm snacks & comforting picks recommended.`;
    case "hot":
      return `Warm ${periodWord} — light & refreshing options recommended.`;
    case "cold":
      return `Cool ${periodWord} — warm meals & comforting dishes recommended.`;
    default:
      return `Pleasant ${periodWord} — balanced meal & snack suggestions.`;
  }
}

export function getTimePeriod(hourOverride?: number): {
  hour: number;
  period: TimePeriod;
  label: string;
} {
  let hour: number;
  if (
    typeof hourOverride === "number" &&
    Number.isInteger(hourOverride) &&
    hourOverride >= 0 &&
    hourOverride <= 23
  ) {
    hour = hourOverride;
  } else {
    // Default to IST (UTC+5:30)
    const now = new Date();
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    hour = new Date(now.getTime() + istOffsetMs).getUTCHours();
  }

  if (hour >= 5 && hour <= 11) {
    return { hour, period: "morning", label: "Morning Breakfast" };
  }
  if (hour >= 12 && hour <= 16) {
    return { hour, period: "afternoon", label: "Afternoon Lunch" };
  }
  if (hour >= 17 && hour <= 20) {
    return { hour, period: "evening", label: "Evening Snacks" };
  }
  return { hour, period: "night", label: "Night Dinner" };
}

function classifyWeather(tempC: number, code: number): {
  condition: WeatherCondition;
  label: string;
} {
  // WMO weather codes for rain / drizzle / thunderstorm
  if (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    code >= 95
  ) {
    return { condition: "rainy", label: "Rainy" };
  }
  if (tempC >= 31) {
    return { condition: "hot", label: "Warm & Sunny" };
  }
  if (tempC <= 18) {
    return { condition: "cold", label: "Cool & Crisp" };
  }
  return { condition: "pleasant", label: "Pleasant" };
}

export async function fetchCityWeather(
  city: string,
  options: {
    forceFail?: boolean;
    coordsOverride?: CityCoords | null;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<WeatherInfo | null> {
  if (options.forceFail) return null;

  const normalized = normalizeCity(city);
  const usingOverride = Boolean(
    options.coordsOverride &&
      Number.isFinite(options.coordsOverride.lat) &&
      Number.isFinite(options.coordsOverride.lng),
  );
  const coords = usingOverride
    ? options.coordsOverride!
    : CITY_COORDS[normalized];
  if (!coords) return null;

  const cacheKey = usingOverride
    ? `${normalized}:${coords.lat.toFixed(2)},${coords.lng.toFixed(2)}`
    : normalized;
  const cached = weatherCache.get(cacheKey);
  if (!options.fetchImpl && cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const doFetch = options.fetchImpl ?? fetch;

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code`;
    const res = await doFetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temp = json.current?.temperature_2m;
    const code = json.current?.weather_code;
    if (typeof temp !== "number" || typeof code !== "number") {
      return null;
    }

    const classified = classifyWeather(temp, code);
    const info: WeatherInfo = {
      city: normalized,
      temperatureC: Math.round(temp),
      weatherCode: code,
      condition: classified.condition,
      label: classified.label,
      source: "open-meteo",
      locationSource: usingOverride ? "address_coordinates" : "city_fallback",
    };

    if (!options.fetchImpl) {
      weatherCache.set(cacheKey, {
        expiresAt: Date.now() + 5 * 60 * 1000,
        data: info,
      });
    }
    return info;
  } catch {
    return null;
  }
}

export async function getContextualRecommendations(
  params: {
    city?: string;
    hour?: number;
    limit?: number;
    forceWeatherFail?: boolean;
    fetchImpl?: typeof fetch;
  },
  user?: AuthenticatedUser,
) {
  const targetCity = normalizeCity(params.city ?? user?.city ?? "Bengaluru");
  const isKnownCity = targetCity in CITY_COORDS;
  const timeInfo = getTimePeriod(params.hour);
  const limit = Math.min(Math.max(params.limit ?? 6, 1), 12);

  // Use authenticated user's default saved address coordinates when available for the target city
  let addressCoords: CityCoords | null = null;
  if (user && !params.forceWeatherFail) {
    const defaultAddr = await prisma.address.findFirst({
      where: {
        userId: user.id,
        city: { equals: targetCity, mode: "insensitive" },
        lat: { not: null },
        lng: { not: null },
      },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      select: { lat: true, lng: true },
    });
    if (defaultAddr?.lat != null && defaultAddr?.lng != null) {
      addressCoords = { lat: defaultAddr.lat, lng: defaultAddr.lng };
    }
  }

  const weather =
    isKnownCity || addressCoords
      ? await fetchCityWeather(targetCity, {
          forceFail: params.forceWeatherFail,
          coordsOverride: addressCoords,
          fetchImpl: params.fetchImpl,
        })
      : null;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: targetCity, mode: "insensitive" },
      isOpen: true,
    },
    include: { dishes: true },
  });

  const diet = user?.diet ?? "veg";
  const allergens = user?.allergens ?? [];
  const budget = user?.budget ?? 600;

  interface ScoredRecommendation {
    score: number;
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    city: string;
    price: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    prepMinutes: number;
    rating: number;
    reason: string;
  }

  const candidates: ScoredRecommendation[] = [];

  for (const r of restaurants) {
    for (const d of r.dishes) {
      const safety = evaluateDishGuardrails(d, {
        diet,
        allergens,
        maxBudget: budget,
      });
      if (!safety.safe) continue;

      let score = d.rating * 2;
      const reasons: string[] = [];
      const lowerName = d.name.toLowerCase();
      const lowerCuisine = r.cuisine.toLowerCase();

      // Time-of-day scoring
      if (timeInfo.period === "morning") {
        if (
          /dosa|idli|poha|upma|paratha|uttapam|breakfast/.test(lowerName) ||
          lowerCuisine === "south indian" ||
          lowerCuisine === "healthy"
        ) {
          score += 5;
          reasons.push("Great for morning");
        }
      } else if (timeInfo.period === "afternoon") {
        if (
          /thali|biryani|rice|meal|pulao|curry|bowl/.test(lowerName) ||
          lowerCuisine === "north indian" ||
          lowerCuisine === "biryani"
        ) {
          score += 5;
          reasons.push("Hearty lunch pick");
        }
      } else if (timeInfo.period === "evening") {
        if (
          /chaat|samosa|pakora|roll|momos|vada|tikki|sweet|gulab|halwa/.test(
            lowerName,
          ) ||
          lowerCuisine === "street food" ||
          lowerCuisine === "desserts"
        ) {
          score += 5;
          reasons.push("Evening snack favourite");
        }
      } else {
        if (
          /biryani|paneer|curry|noodles|fried rice|masala|dal/.test(
            lowerName,
          ) ||
          lowerCuisine === "north indian" ||
          lowerCuisine === "chinese"
        ) {
          score += 5;
          reasons.push("Popular dinner choice");
        }
      }

      // Weather-aware scoring
      if (weather?.condition === "rainy") {
        if (
          /soup|pakora|chaat|chai|bhajji|masala|curry|noodles/.test(
            lowerName,
          ) ||
          d.spiceLevel >= 2
        ) {
          score += 4;
          reasons.push("Warm comfort for rainy weather");
        }
      } else if (weather?.condition === "hot") {
        if (
          /salad|bowl|raita|curd|lassi|shake|ice|kulfi|dosa|idli/.test(
            lowerName,
          ) ||
          lowerCuisine === "healthy" ||
          d.spiceLevel <= 2
        ) {
          score += 4;
          reasons.push("Light & refreshing for warm weather");
        }
      } else if (weather?.condition === "cold") {
        if (
          /soup|curry|biryani|dal|halwa|masala|tandoori/.test(lowerName) ||
          d.spiceLevel >= 2
        ) {
          score += 4;
          reasons.push("Warm & comforting for cool weather");
        }
      }

      if (reasons.length === 0) {
        reasons.push(`Top-rated ${r.cuisine} option`);
      }

      candidates.push({
        score,
        dishId: d.id,
        dishName: d.name,
        restaurantId: r.id,
        restaurantName: r.name,
        cuisine: r.cuisine,
        city: r.city,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        prepMinutes: d.prepMinutes,
        rating: d.rating,
        reason: reasons.join(" · "),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.price - b.price);

  return {
    city: targetCity,
    knownCity: isKnownCity,
    timeContext: timeInfo,
    weather,
    weatherStatus: weather ? "live" : "unavailable",
    weatherInsight: weather ? buildWeatherInsight(weather, timeInfo.period) : null,
    weatherLocationSource: weather ? weather.locationSource : null,
    appliedGuardrails: {
      diet,
      allergens,
      budget,
    },
    items: candidates.slice(0, limit),
  };
}
