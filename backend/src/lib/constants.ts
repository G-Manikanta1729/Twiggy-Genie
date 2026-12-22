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

export type DietTypeValue = (typeof DIET_TYPES)[number];

export const KNOWN_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanuts: "peanut",
  peanut: "peanut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  tree_nut: "tree_nut",
  nuts: "tree_nut",
  eggs: "egg",
  egg: "egg",
  milk: "dairy",
  lactose: "dairy",
  dairy: "dairy",
  wheat: "gluten",
  gluten: "gluten",
  soya: "soy",
  soy: "soy",
  shellfish: "shellfish",
  prawns: "shellfish",
  prawn: "shellfish",
  shrimp: "shellfish",
};

export function normalizeAllergen(value: string): string {
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, " ");
  return ALLERGEN_ALIASES[cleaned] ?? cleaned.replace(/\s+/g, "_");
}

export function normalizeAllergens(values: string[]): string[] {
  const unique = new Set<string>();
  for (const item of values) {
    const normalized = normalizeAllergen(item);
    if (normalized.length > 0) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).sort();
}

export function normalizeCity(value: string): string {
  const trimmed = value.trim();
  const match = SUPPORTED_CITIES.find(
    (city) => city.toLowerCase() === trimmed.toLowerCase(),
  );
  return match ?? trimmed;
}
