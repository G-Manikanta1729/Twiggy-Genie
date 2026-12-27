import {
  DISH_ASSET_CATALOG,
  DISH_ID_TO_ASSET_KEY,
  DISH_VARIANT_IDS,
} from "../data/dishImages";
import { RESTAURANT_IMAGES } from "../data/restaurantImages";

export const RESTAURANT_FALLBACK_IMAGE =
  "/images/fallbacks/restaurant-fallback.svg";
export const DISH_FALLBACK_IMAGE = "/images/fallbacks/dish-fallback.svg";

export interface ResolvedImage {
  src: string;
  fallbackSrc: string;
  alt: string;
  isRepresentative: boolean;
}

export function resolveRestaurantImage(
  restaurantId: string,
  name?: string,
  cuisine?: string,
): ResolvedImage {
  const entry = RESTAURANT_IMAGES[restaurantId];
  if (!entry) {
    return {
      src: RESTAURANT_FALLBACK_IMAGE,
      fallbackSrc: RESTAURANT_FALLBACK_IMAGE,
      alt: name
        ? `${name}${cuisine ? ` — ${cuisine}` : ""}`
        : "Twiggy Genie restaurant",
      isRepresentative: true,
    };
  }
  return {
    src: entry.src,
    fallbackSrc: RESTAURANT_FALLBACK_IMAGE,
    alt: entry.alt,
    isRepresentative: entry.isRepresentative,
  };
}

export function resolveDishImage(
  dishId: string,
  dishName?: string,
): ResolvedImage {
  const assetKey = DISH_ID_TO_ASSET_KEY[dishId];
  const asset = assetKey ? DISH_ASSET_CATALOG[assetKey] : undefined;
  if (!asset) {
    return {
      src: DISH_FALLBACK_IMAGE,
      fallbackSrc: DISH_FALLBACK_IMAGE,
      alt: dishName ?? "Dish photograph",
      isRepresentative: true,
    };
  }
  return {
    src: asset.src,
    fallbackSrc: DISH_FALLBACK_IMAGE,
    alt: dishName ?? "Dish photograph",
    isRepresentative: Boolean(DISH_VARIANT_IDS[dishId]) || !asset.exact,
  };
}
