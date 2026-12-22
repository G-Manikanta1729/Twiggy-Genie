export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export const DIET_TYPES = ["veg", "jain", "eggetarian", "nonveg"] as const;

export type DietType = (typeof DIET_TYPES)[number];

export const DIET_OPTIONS: Array<{
  value: DietType;
  label: string;
  description: string;
  badgeColor: string;
}> = [
  {
    value: "veg",
    label: "Vegetarian",
    description: "Plant-based & dairy dishes only",
    badgeColor: "bg-emerald-500",
  },
  {
    value: "jain",
    label: "Jain",
    description: "Strictly Jain-friendly veg dishes",
    badgeColor: "bg-green-600",
  },
  {
    value: "eggetarian",
    label: "Eggetarian",
    description: "Vegetarian plus egg dishes",
    badgeColor: "bg-amber-500",
  },
  {
    value: "nonveg",
    label: "Non-Veg",
    description: "All cuisines including meat & seafood",
    badgeColor: "bg-rose-500",
  },
];

export const KNOWN_ALLERGENS: Array<{ value: string; label: string }> = [
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree Nut" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
];

export interface User {
  id: string;
  name: string;
  email: string;
  city: string;
  diet: DietType;
  allergens: string[];
  budget: number;
  isEvalUser: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Address {
  id: string;
  label: string;
  line1: string;
  area: string | null;
  city: string;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface ProfileResponse {
  user: User;
  addresses: Address[];
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  city: string;
  diet: DietType;
  allergens: string[];
  budget: number;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface UpdateProfilePayload {
  name?: string;
  city?: string;
  diet?: DietType;
  allergens?: string[];
  budget?: number;
}

export interface AddressPayload {
  label: string;
  line1: string;
  area?: string | null;
  city: string;
  pincode?: string | null;
  lat?: number | null;
  lng?: number | null;
  isDefault?: boolean;
}
