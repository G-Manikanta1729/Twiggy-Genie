import { useCallback, useMemo, useState, type ReactNode } from "react";
import type {
  ArenaComparisonResponse,
  BudgetCartOptimizeResponse,
  BudgetDiscoverResponse,
  IngredientMatchItem,
  MealPlanResponse,
  MoodItem,
  SproutUiAction,
} from "../lib/api";
import {
  IntelligenceContext,
  type HubTabId,
  type IntelligenceContextValue,
} from "./useIntelligence";

export function IntelligenceProvider({ children }: { children: ReactNode }) {
  const [activeTab, setActiveTab] = useState<HubTabId>("planner");
  const [mealPlan, setMealPlan] = useState<MealPlanResponse["plan"] | null>(
    null,
  );
  const [ingredients, setIngredients] = useState<string[]>([
    "paneer",
    "tomato",
  ]);
  const [ingredientResults, setIngredientResults] = useState<
    IngredientMatchItem[]
  >([]);
  const [selectedMood, setSelectedMood] = useState("spicy");
  const [moodResults, setMoodResults] = useState<MoodItem[]>([]);
  const [arenaResult, setArenaResult] =
    useState<ArenaComparisonResponse | null>(null);
  const [optDiscover, setOptDiscover] =
    useState<BudgetDiscoverResponse | null>(null);
  const [optCart, setOptCart] = useState<BudgetCartOptimizeResponse | null>(
    null,
  );

  // Explicit allowlisted UI action dispatcher (never executes arbitrary code)
  const dispatchSproutAction = useCallback((action: SproutUiAction) => {
    switch (action.type) {
      case "SET_HUB_TAB":
        setActiveTab(action.tab);
        break;
      case "SET_MEAL_PLAN":
        setActiveTab("planner");
        setMealPlan(action.plan as MealPlanResponse["plan"]);
        break;
      case "SET_INGREDIENTS_RESULTS":
        setActiveTab("ingredients");
        setIngredients(action.ingredients);
        setIngredientResults(action.items as IngredientMatchItem[]);
        break;
      case "SET_MOOD_RESULTS":
        setActiveTab("moods");
        setSelectedMood(action.moodId);
        setMoodResults(action.items as MoodItem[]);
        break;
      case "SET_ARENA_RESULTS":
        setActiveTab("arena");
        setArenaResult(action.comparison as ArenaComparisonResponse);
        break;
      case "SET_BUDGET_OPTIMIZER":
        setActiveTab("optimizer");
        if (action.mode === "optimize_cart") {
          setOptDiscover(null);
          setOptCart(action.result as BudgetCartOptimizeResponse);
        } else {
          setOptCart(null);
          setOptDiscover(action.result as BudgetDiscoverResponse);
        }
        break;
    }
  }, []);

  const value = useMemo<IntelligenceContextValue>(
    () => ({
      activeTab,
      setActiveTab,
      mealPlan,
      setMealPlan,
      ingredients,
      setIngredients,
      ingredientResults,
      setIngredientResults,
      selectedMood,
      setSelectedMood,
      moodResults,
      setMoodResults,
      arenaResult,
      setArenaResult,
      optDiscover,
      setOptDiscover,
      optCart,
      setOptCart,
      dispatchSproutAction,
    }),
    [
      activeTab,
      mealPlan,
      ingredients,
      ingredientResults,
      selectedMood,
      moodResults,
      arenaResult,
      optDiscover,
      optCart,
      dispatchSproutAction,
    ],
  );

  return (
    <IntelligenceContext.Provider value={value}>
      {children}
    </IntelligenceContext.Provider>
  );
}
