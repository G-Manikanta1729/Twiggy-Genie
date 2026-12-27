import { createContext, useContext } from "react";
import type {
  ArenaComparisonResponse,
  BudgetCartOptimizeResponse,
  BudgetDiscoverResponse,
  IngredientMatchItem,
  MealPlanResponse,
  MoodItem,
  SproutUiAction,
} from "../lib/api";

export type HubTabId = "planner" | "ingredients" | "moods" | "arena" | "optimizer";

export interface IntelligenceContextValue {
  activeTab: HubTabId;
  setActiveTab: (tab: HubTabId) => void;
  mealPlan: MealPlanResponse["plan"] | null;
  setMealPlan: (plan: MealPlanResponse["plan"] | null) => void;
  ingredients: string[];
  setIngredients: (
    next: string[] | ((prev: string[]) => string[]),
  ) => void;
  ingredientResults: IngredientMatchItem[];
  setIngredientResults: (items: IngredientMatchItem[]) => void;
  selectedMood: string;
  setSelectedMood: (mood: string) => void;
  moodResults: MoodItem[];
  setMoodResults: (items: MoodItem[]) => void;
  arenaResult: ArenaComparisonResponse | null;
  setArenaResult: (res: ArenaComparisonResponse | null) => void;
  optDiscover: BudgetDiscoverResponse | null;
  setOptDiscover: (res: BudgetDiscoverResponse | null) => void;
  optCart: BudgetCartOptimizeResponse | null;
  setOptCart: (res: BudgetCartOptimizeResponse | null) => void;
  dispatchSproutAction: (action: SproutUiAction) => void;
}

export const IntelligenceContext =
  createContext<IntelligenceContextValue | null>(null);

export function useIntelligence(): IntelligenceContextValue {
  const ctx = useContext(IntelligenceContext);
  if (!ctx) {
    throw new Error(
      "useIntelligence must be used inside an IntelligenceProvider",
    );
  }
  return ctx;
}
