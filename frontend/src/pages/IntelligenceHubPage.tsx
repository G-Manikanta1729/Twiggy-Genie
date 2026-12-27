import {
  CalendarRange,
  Check,
  Flame,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  ShoppingBag,
  Sparkles,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Alert } from "../components/Alert";
import { CompareDishButton } from "../components/CompareDishButton";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { useIntelligence } from "../context/useIntelligence";
import {
  ApiError,
  intelligenceApi,
  restaurantApi,
  type MealSlot,
} from "../lib/api";
import type { RestaurantCard } from "../types/restaurant";

type TabId = "planner" | "ingredients" | "moods" | "arena" | "optimizer";

const MEAL_OPTIONS: Array<{ id: MealSlot; label: string }> = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "evening_snacks", label: "Evening Snacks" },
  { id: "dinner", label: "Dinner" },
];

const QUICK_INGREDIENTS = [
  "paneer",
  "tomato",
  "onion",
  "capsicum",
  "potato",
  "rice",
  "dal",
  "chocolate",
];

export function IntelligenceHubPage() {
  const { user } = useAuth();
  const { addItem, updateQuantity } = useCart();
  const navigate = useNavigate();

  const {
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
  } = useIntelligence();

  const [feedback, setFeedback] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  // 1. Meal Planner state
  const [planBudget, setPlanBudget] = useState(String(user?.budget ?? 500));
  const [selectedMeals, setSelectedMeals] = useState<MealSlot[]>([
    "breakfast",
    "lunch",
    "evening_snacks",
    "dinner",
  ]);
  const [planning, setPlanning] = useState(false);

  // 2. Ingredients state
  const [ingredientInput, setIngredientInput] = useState("");
  const [searchingIng, setSearchingIng] = useState(false);

  // 3. Moods state
  const [moods, setMoods] = useState<
    Array<{ id: string; label: string; description: string }>
  >([]);
  const [loadingMood, setLoadingMood] = useState(false);

  // 4. Arena state
  const [cityRestaurants, setCityRestaurants] = useState<RestaurantCard[]>([]);
  const [selectedRestIds, setSelectedRestIds] = useState<string[]>([]);
  const [arenaPriority, setArenaPriority] = useState("highest_rating");
  const [comparing, setComparing] = useState(false);

  // 5. Budget Optimizer state
  const [optBudget, setOptBudget] = useState("300");
  const [optimizing, setOptimizing] = useState(false);

  useEffect(() => {
    intelligenceApi
      .getMoods()
      .then((res) => setMoods(res.moods))
      .catch(() => undefined);

    restaurantApi
      .list({
        city: user?.city ?? "Bengaluru",
        onlyOpen: true,
        limit: 12,
      })
      .then((res) => {
        setCityRestaurants(res.items);
        setSelectedRestIds(res.items.slice(0, 3).map((r) => r.id));
      })
      .catch(() => undefined);
  }, [user?.city]);

  async function handleQuickAddToCart(dishId: string, dishName: string) {
    if (!user) {
      navigate("/login");
      return;
    }
    setFeedback(null);
    try {
      await addItem(dishId, 1);
      setFeedback({ variant: "success", message: `Added ${dishName} to cart.` });
    } catch (err) {
      setFeedback({
        variant: "error",
        message: err instanceof ApiError ? err.message : "Could not add dish.",
      });
    }
  }

  async function handleGeneratePlan() {
    setPlanning(true);
    setFeedback(null);
    try {
      const res = await intelligenceApi.generateMealPlan({
        city: user?.city ?? "Bengaluru",
        totalBudget: Number(planBudget) || 500,
        meals: selectedMeals,
      });
      setMealPlan(res.plan);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not generate plan.",
      });
    } finally {
      setPlanning(false);
    }
  }

  async function handleReplaceMeal(slot: MealSlot, currentDishId: string, maxPrice: number) {
    if (!mealPlan) return;
    try {
      const res = await intelligenceApi.replaceMeal({
        city: mealPlan.city,
        meal: slot,
        maxPrice,
        excludeDishIds: [currentDishId],
      });
      const alt = res.alternatives[0];
      if (!alt) {
        setFeedback({
          variant: "error",
          message: `No cheaper alternative found for ${slot}.`,
        });
        return;
      }
      const nextMeals = mealPlan.meals.map((m) =>
        m.meal === slot ? { ...m, dish: alt } : m,
      );
      const nextSub = nextMeals.reduce((s, m) => s + (m.dish?.price ?? 0), 0);
      setMealPlan({
        ...mealPlan,
        meals: nextMeals,
        dishSubtotal: nextSub,
        remainingBudget: Math.max(0, mealPlan.totalBudget - nextSub),
        budgetUtilizationPct: Math.round((nextSub / mealPlan.totalBudget) * 100),
      });
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not replace meal.",
      });
    }
  }

  async function handleSearchIngredients() {
    if (ingredients.length === 0) return;
    setSearchingIng(true);
    setFeedback(null);
    try {
      const res = await intelligenceApi.discoverByIngredients({
        ingredients,
        city: user?.city ?? "Bengaluru",
      });
      setIngredientResults(res.items);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Ingredient search failed.",
      });
    } finally {
      setSearchingIng(false);
    }
  }

  async function handleSelectMood(moodId: string) {
    setSelectedMood(moodId);
    setLoadingMood(true);
    setFeedback(null);
    try {
      const res = await intelligenceApi.discoverByMood({
        mood: moodId,
        city: user?.city ?? "Bengaluru",
      });
      setMoodResults(res.items);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Mood discovery failed.",
      });
    } finally {
      setLoadingMood(false);
    }
  }

  async function handleCompareArena() {
    setComparing(true);
    setFeedback(null);
    try {
      const res = await intelligenceApi.compareArena({
        restaurantIds:
          selectedRestIds.length >= 2 ? selectedRestIds : undefined,
        city: user?.city ?? "Bengaluru",
        priority: arenaPriority,
      });
      setArenaResult(res);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Comparison failed.",
      });
    } finally {
      setComparing(false);
    }
  }

  async function handleOptimizeDiscover() {
    setOptimizing(true);
    setOptCart(null);
    setFeedback(null);
    try {
      const res = await intelligenceApi.optimizeBudget({
        budget: Number(optBudget) || 300,
        city: user?.city ?? "Bengaluru",
      });
      setOptDiscover(res);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Optimization failed.",
      });
    } finally {
      setOptimizing(false);
    }
  }

  async function handleOptimizeCart() {
    if (!user) {
      navigate("/login");
      return;
    }
    setOptimizing(true);
    setOptDiscover(null);
    setFeedback(null);
    try {
      const res = await intelligenceApi.optimizeCart({
        budget: Number(optBudget) || 300,
      });
      setOptCart(res);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Cart optimization failed.",
      });
    } finally {
      setOptimizing(false);
    }
  }

  async function handleApplyCartChanges() {
    if (!optCart) return;
    setFeedback(null);
    try {
      for (const ch of optCart.changes) {
        await updateQuantity(ch.dishId, ch.proposedQty);
      }
      setOptCart(null);
      setFeedback({
        variant: "success",
        message: "Approved cart budget optimizations have been applied.",
      });
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not apply cart updates.",
      });
    }
  }

  const tabs: Array<{ id: TabId; label: string; icon: typeof Sparkles }> = [
    { id: "planner", label: "Meal Planner", icon: CalendarRange },
    { id: "ingredients", label: "Fridge-to-Food", icon: Utensils },
    { id: "moods", label: "Food Moods", icon: Flame },
    { id: "arena", label: "Decision Arena", icon: Scale },
    { id: "optimizer", label: "Budget Optimizer", icon: Wallet },
  ];

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Sprout AI Dining Intelligence</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink-950">
          Smart Dining Hub
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Plan daily meals, match fridge ingredients, explore moods, compare
          restaurants, and optimize your budget — powered by real catalogue data.
        </p>
      </header>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                active
                  ? "bg-sprout-600 text-white shadow-xs"
                  : "border border-surface-border bg-white text-ink-700 hover:bg-sprout-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <Alert
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* TAB 1: Smart Meal Planner */}
      {activeTab === "planner" && (
        <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-700">
                Daily Budget (₹)
              </label>
              <input
                type="number"
                min={100}
                max={10000}
                value={planBudget}
                onChange={(e) => setPlanBudget(e.target.value)}
                className="w-36 rounded-xl border border-surface-border px-3 py-2 text-sm font-semibold"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {MEAL_OPTIONS.map((m) => {
                const on = selectedMeals.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setSelectedMeals((prev) =>
                        on && prev.length > 1
                          ? prev.filter((x) => x !== m.id)
                          : on
                            ? prev
                            : [...prev, m.id],
                      )
                    }
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                      on
                        ? "border-sprout-500 bg-sprout-50 text-sprout-800"
                        : "border-surface-border text-ink-500"
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={planning}
              onClick={() => void handleGeneratePlan()}
              className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
            >
              {planning && <Loader2 className="h-4 w-4 animate-spin" />}
              Generate Meal Plan
            </button>
          </div>

          {mealPlan && (
            <div className="space-y-4 border-t border-surface-border pt-5">
              <div className="rounded-2xl bg-surface-canvas p-4 text-xs">
                <div className="flex flex-wrap justify-between gap-2 font-bold text-ink-950">
                  <span>
                    Dish Subtotal: ₹{mealPlan.dishSubtotal} / ₹
                    {mealPlan.totalBudget}
                  </span>
                  <span className="text-sprout-700">
                    Remaining: ₹{mealPlan.remainingBudget} (
                    {mealPlan.budgetUtilizationPct}% used)
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-sprout-600"
                    style={{
                      width: `${Math.min(100, mealPlan.budgetUtilizationPct)}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-ink-500">
                  {mealPlan.estimatedDeliveryNote}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {mealPlan.meals.map((slot) => (
                  <div
                    key={slot.meal}
                    className="flex flex-col justify-between rounded-2xl border border-surface-border p-4"
                  >
                    <div>
                      <span className="text-[11px] font-bold tracking-wide text-sprout-700 uppercase">
                        {slot.label}
                      </span>
                      {slot.dish ? (
                        <>
                          <div className="mt-1 flex items-start justify-between gap-2">
                            <h3 className="font-display text-base font-bold text-ink-950">
                              {slot.dish.name}
                            </h3>
                            <span className="font-bold text-ink-950">
                              ₹{slot.dish.price}
                            </span>
                          </div>
                          <p className="text-xs text-ink-500">
                            {slot.dish.restaurantName} · {slot.dish.cuisine}
                          </p>
                        </>
                      ) : (
                        <p className="mt-2 text-xs text-ink-500">{slot.note}</p>
                      )}
                    </div>

                    {slot.dish && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-3">
                        <CompareDishButton
                          compact
                          dish={{
                            id: slot.dish.id,
                            name: slot.dish.name,
                            restaurantId: slot.dish.restaurantId,
                            restaurantName: slot.dish.restaurantName,
                            price: slot.dish.price,
                            vegType: slot.dish.vegType,
                            spiceLevel: slot.dish.spiceLevel,
                          }}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void handleReplaceMeal(
                                slot.meal,
                                slot.dish!.id,
                                slot.dish!.price,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-surface-border px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Cheaper option
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleQuickAddToCart(
                                slot.dish!.id,
                                slot.dish!.name,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sprout-700"
                          >
                            <ShoppingBag className="h-3 w-3" />
                            Add to cart
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Fridge-to-Food */}
      {activeTab === "ingredients" && (
        <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={ingredientInput}
              onChange={(e) => setIngredientInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && ingredientInput.trim()) {
                  e.preventDefault();
                  setIngredients((prev) =>
                    Array.from(new Set([...prev, ingredientInput.trim().toLowerCase()])),
                  );
                  setIngredientInput("");
                }
              }}
              placeholder="Add an ingredient (e.g. paneer, tamatar, capsicum)..."
              className="min-w-[240px] flex-1 rounded-xl border border-surface-border px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => {
                if (!ingredientInput.trim()) return;
                setIngredients((prev) =>
                  Array.from(new Set([...prev, ingredientInput.trim().toLowerCase()])),
                );
                setIngredientInput("");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-border px-3.5 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
            <button
              type="button"
              disabled={searchingIng || ingredients.length === 0}
              onClick={() => void handleSearchIngredients()}
              className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-5 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
            >
              {searchingIng && <Loader2 className="h-4 w-4 animate-spin" />}
              Find Matching Dishes
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ingredients.map((ing) => (
              <span
                key={ing}
                className="inline-flex items-center gap-1 rounded-full bg-sprout-100 px-3 py-1 text-xs font-semibold text-sprout-900"
              >
                {ing}
                <button
                  type="button"
                  onClick={() =>
                    setIngredients((prev) => prev.filter((x) => x !== ing))
                  }
                  aria-label={`Remove ${ing}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {QUICK_INGREDIENTS.filter((q) => !ingredients.includes(q)).map(
              (q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setIngredients((prev) => [...prev, q])}
                  className="rounded-full border border-dashed border-surface-border px-2.5 py-1 text-[11px] text-ink-500 hover:border-sprout-400"
                >
                  + {q}
                </button>
              ),
            )}
          </div>

          {ingredientResults.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {ingredientResults.map((item) => (
                <div
                  key={item.dishId}
                  className="flex flex-col justify-between rounded-2xl border border-surface-border p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-ink-950">
                        {item.dishName}
                      </h3>
                      <span className="rounded-full bg-sky-dome-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-dome-600">
                        {item.matchPercentage}% match
                      </span>
                    </div>
                    <p className="text-xs text-ink-500">
                      {item.restaurantName} · ₹{item.price}
                    </p>
                    <p className="mt-2 text-[11px] text-ink-700">{item.note}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <CompareDishButton
                      compact
                      dish={{
                        id: item.dishId,
                        name: item.dishName,
                        restaurantId: item.restaurantId,
                        restaurantName: item.restaurantName,
                        price: item.price,
                        vegType: item.vegType,
                        spiceLevel: item.spiceLevel,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickAddToCart(item.dishId, item.dishName)
                      }
                      className="rounded-lg bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Add to cart
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Food Moods */}
      {activeTab === "moods" && (
        <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {moods.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => void handleSelectMood(m.id)}
                className={`rounded-2xl border p-3.5 text-left transition ${
                  selectedMood === m.id
                    ? "border-sprout-600 bg-sprout-50 ring-2 ring-sprout-500/20"
                    : "border-surface-border hover:border-sprout-300"
                }`}
              >
                <p className="font-display text-xs font-bold text-ink-950">
                  {m.label}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-500">
                  {m.description}
                </p>
              </button>
            ))}
          </div>

          {loadingMood ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-sprout-600" />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {moodResults.map((item) => (
                <div
                  key={item.dishId}
                  className="flex flex-col justify-between rounded-2xl border border-surface-border p-4"
                >
                  <div>
                    <div className="flex justify-between">
                      <h3 className="font-display text-sm font-bold text-ink-950">
                        {item.dishName}
                      </h3>
                      <span className="font-bold text-ink-950">
                        ₹{item.price}
                      </span>
                    </div>
                    <p className="text-xs text-ink-500">
                      {item.restaurantName} · Spice {item.spiceLevel}/5
                    </p>
                    <p className="mt-2 text-[11px] font-medium text-sprout-700">
                      {item.explanation}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-2">
                    <CompareDishButton
                      compact
                      dish={{
                        id: item.dishId,
                        name: item.dishName,
                        restaurantId: item.restaurantId,
                        restaurantName: item.restaurantName,
                        price: item.price,
                        vegType: item.vegType,
                        spiceLevel: item.spiceLevel,
                      }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickAddToCart(item.dishId, item.dishName)
                      }
                      className="rounded-lg bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Add to cart
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: Decision Arena */}
      {activeTab === "arena" && (
        <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {cityRestaurants.slice(0, 8).map((r) => {
                const picked = selectedRestIds.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      setSelectedRestIds((prev) =>
                        picked
                          ? prev.filter((x) => x !== r.id)
                          : prev.length < 4
                            ? [...prev, r.id]
                            : prev,
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                      picked
                        ? "border-sprout-600 bg-sprout-50 text-sprout-800"
                        : "border-surface-border text-ink-700"
                    }`}
                  >
                    {picked && <Check className="h-3 w-3" />}
                    {r.name}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={arenaPriority}
                onChange={(e) => setArenaPriority(e.target.value)}
                className="rounded-xl border border-surface-border px-3 py-2 text-xs font-semibold"
              >
                <option value="highest_rating">Highest Rating</option>
                <option value="lowest_price">Lowest Price</option>
                <option value="dietary_compatibility">
                  Best Dietary Compatibility
                </option>
                <option value="spiciest">Spiciest Food</option>
                <option value="budget_fit">Best Budget Fit</option>
              </select>

              <button
                type="button"
                disabled={comparing || selectedRestIds.length < 2}
                onClick={() => void handleCompareArena()}
                className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
              >
                {comparing && <Loader2 className="h-4 w-4 animate-spin" />}
                Compare ({selectedRestIds.length})
              </button>
            </div>
          </div>

          {arenaResult && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-sprout-200 bg-sprout-50/60 p-4 text-xs font-medium text-sprout-900">
                <strong>Sprout Recommendation:</strong>{" "}
                {arenaResult.recommendation.explanation}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {arenaResult.restaurants.map((r, idx) => (
                  <div
                    key={r.id}
                    className={`flex flex-col justify-between rounded-2xl border p-4 ${
                      idx === 0
                        ? "border-sprout-500 ring-2 ring-sprout-500/20"
                        : "border-surface-border"
                    }`}
                  >
                    <div className="space-y-2 text-xs">
                      <div className="flex items-start justify-between">
                        <h3 className="font-display text-sm font-bold text-ink-950">
                          {r.name}
                        </h3>
                        <span className="font-bold text-emerald-700">
                          ★ {r.rating.toFixed(1)}
                        </span>
                      </div>
                      <p className="text-ink-500">{r.cuisine}</p>
                      <p>Price range: {r.priceRangeDisplay}</p>
                      <p>Delivery: {r.deliveryChargeLabel}</p>
                      <p>Safe dishes: {r.safeDishesCount}</p>
                    </div>
                    <Link
                      to={`/restaurants/${encodeURIComponent(r.id)}`}
                      className="mt-4 rounded-xl bg-surface-canvas py-2 text-center text-xs font-semibold text-sprout-700 hover:bg-sprout-50"
                    >
                      Open Menu →
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 5: Smart Budget Optimizer */}
      {activeTab === "optimizer" && (
        <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-ink-700">
                Target Budget (₹)
              </label>
              <input
                type="number"
                min={50}
                max={10000}
                value={optBudget}
                onChange={(e) => setOptBudget(e.target.value)}
                className="w-36 rounded-xl border border-surface-border px-3 py-2 text-sm font-semibold"
              />
            </div>

            <button
              type="button"
              disabled={optimizing}
              onClick={() => void handleOptimizeDiscover()}
              className="rounded-xl bg-sprout-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
            >
              Find Max Variety
            </button>

            <button
              type="button"
              disabled={optimizing}
              onClick={() => void handleOptimizeCart()}
              className="rounded-xl border border-surface-border px-4 py-2.5 text-xs font-semibold text-ink-900 hover:bg-surface-canvas disabled:opacity-60"
            >
              Optimize My Current Cart
            </button>
          </div>

          {optDiscover?.combo && (
            <div className="rounded-2xl border border-surface-border bg-surface-canvas/60 p-5 text-xs">
              <h3 className="font-display text-base font-bold text-ink-950">
                {optDiscover.combo.distinctDishCount} Distinct Dishes at{" "}
                {optDiscover.combo.restaurantName}
              </h3>
              <ul className="mt-3 space-y-1.5">
                {optDiscover.combo.items.map((i) => (
                  <li key={i.dishId} className="flex justify-between">
                    <span>
                      {i.dishName} ({i.vegType})
                    </span>
                    <span className="font-semibold">₹{i.price}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 space-y-1 border-t border-surface-border pt-3">
                <div className="flex justify-between text-ink-500">
                  <span>Food Subtotal</span>
                  <span>₹{optDiscover.combo.subtotal}</span>
                </div>
                <div className="flex justify-between text-ink-500">
                  <span>Delivery Charge</span>
                  <span>
                    {optDiscover.combo.deliveryFee === 0
                      ? "FREE"
                      : `₹${optDiscover.combo.deliveryFee}`}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-extrabold text-ink-950">
                  <span>Final Total</span>
                  <span>₹{optDiscover.combo.totalAmount}</span>
                </div>
              </div>
              <Link
                to={`/restaurants/${encodeURIComponent(optDiscover.combo.restaurantId)}`}
                className="mt-4 inline-block rounded-xl bg-sprout-600 px-4 py-2 font-semibold text-white"
              >
                Order from {optDiscover.combo.restaurantName} →
              </Link>
            </div>
          )}

          {optCart && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50/50 p-5 text-xs">
              <h3 className="font-display text-sm font-bold text-ink-950">
                Proposed Cart Adjustment (Requires Your Approval)
              </h3>
              <p className="mt-1 text-ink-700">
                Current Total: ₹{optCart.currentTotal} → Proposed Total: ₹
                {optCart.proposedTotal} (Subtotal ₹{optCart.proposedSubtotal} +
                Delivery ₹{optCart.proposedDeliveryFee})
              </p>
              <ul className="mt-3 space-y-1">
                {optCart.changes.map((c) => (
                  <li key={c.dishId}>
                    {c.dishName}: qty {c.currentQty} → {c.proposedQty}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => void handleApplyCartChanges()}
                className="mt-4 rounded-xl bg-sprout-600 px-4 py-2 font-semibold text-white hover:bg-sprout-700"
              >
                Approve &amp; Apply Cart Changes
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
