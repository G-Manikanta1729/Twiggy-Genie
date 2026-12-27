export type VegType = "veg" | "egg" | "nonveg";

export interface EtaEstimate {
  etaMinutes: number;
  prepMinutes: number;
  travelMinutes: number;
  distanceKm: number | null;
  etaSource: "haversine_gps" | "city_fallback_no_gps";
}

export interface RestaurantCard {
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

export interface RestaurantsListResponse {
  items: RestaurantCard[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  appliedProfile: {
    diet: string;
    allergens: string[];
    budget: number;
    city: string;
  } | null;
}

export interface DishSafety {
  safe: boolean;
  dietAllowed: boolean;
  allergenSafe: boolean;
  withinBudget: boolean;
  matchedAllergens: string[];
  reasons: string[];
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

export interface RecommendationExplanation {
  reasons: string[];
  unavailableData: string[];
}

export interface MenuDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  eta: EtaEstimate;
  safety: DishSafety;
  transparency?: DishTransparency;
  whyRecommended?: RecommendationExplanation;
}

export interface RestaurantMenuResponse {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    rating: number;
    openHours: string;
    isOpen: boolean;
    priceBand: number;
  };
  items: MenuDish[];
  totalCount: number;
  appliedProfile: {
    diet: string;
    allergens: string[];
    budget: number;
  } | null;
}
