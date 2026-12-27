import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Clock,
  ExternalLink,
  Flame,
  History,
  Info,
  Leaf,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SkipForward,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "../components/Alert";
import { SmartImage } from "../components/SmartImage";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { useDishCompare } from "../context/useDishCompare";
import {
  ApiError,
  intelligenceApi,
  type DishComparePrepareResponse,
  type DishCompareReportResponse,
} from "../lib/api";
import { resolveDishImage } from "../utils/imageResolver";

function VegIndicator({ vegType }: { vegType: string }) {
  const isVeg = vegType === "veg";
  const isEgg = vegType === "egg";
  return (
    <span
      title={vegType}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
        isVeg
          ? "border-emerald-600"
          : isEgg
            ? "border-amber-600"
            : "border-rose-600"
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full ${
          isVeg ? "bg-emerald-600" : isEgg ? "bg-amber-600" : "bg-rose-600"
        }`}
      />
    </span>
  );
}

export function DishComparePage() {
  const { user } = useAuth();
  const { cart, addItem, openDrawer } = useCart();
  const { items, removeDish, clearCompare } = useDishCompare();

  const dishIds = useMemo(() => items.map((i) => i.id), [items]);
  const dishIdsKey = dishIds.join(",");

  const [prepared, setPrepared] = useState<DishComparePrepareResponse | null>(
    null,
  );
  const [report, setReport] = useState<DishCompareReportResponse | null>(null);
  const [loadingPrepare, setLoadingPrepare] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cartFeedback, setCartFeedback] = useState<string | null>(null);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [replacePromptDishId, setReplacePromptDishId] = useState<string | null>(
    null,
  );

  const [selectedIngredients, setSelectedIngredients] = useState<string[]>([]);
  const [selectedTastes, setSelectedTastes] = useState<string[]>([]);
  const [acceptedInferredIngredients, setAcceptedInferredIngredients] =
    useState<string[]>([]);
  const [acceptedInferredTastes, setAcceptedInferredTastes] = useState<
    string[]
  >([]);
  const [step, setStep] = useState<"preferences" | "report">("preferences");

  const loadPreparation = useCallback(async (ids: string[]) => {
    if (ids.length === 0) {
      setPrepared(null);
      return;
    }
    setLoadingPrepare(true);
    setError(null);
    try {
      const res = await intelligenceApi.prepareDishCompare(ids);
      setPrepared(res);
      if (res.unavailableDishIds.length > 0) {
        for (const badId of res.unavailableDishIds) {
          removeDish(badId);
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load selected dishes for comparison.",
      );
    } finally {
      setLoadingPrepare(false);
    }
  }, [removeDish]);

  useEffect(() => {
    if (!dishIdsKey) return;
    const t = window.setTimeout(() => {
      void loadPreparation(dishIds);
    }, 0);
    return () => window.clearTimeout(t);
  }, [dishIdsKey, user?.id, loadPreparation, dishIds]);

  async function runReport(options?: {
    skipAll?: boolean;
    skipIngredients?: boolean;
    skipTastes?: boolean;
  }) {
    if (dishIds.length < 2) {
      setError("Please select at least 2 dishes to run Final Compare.");
      return;
    }
    setGeneratingReport(true);
    setError(null);
    setCartFeedback(null);

    const skippedIngredients =
      options?.skipAll ||
      options?.skipIngredients ||
      (selectedIngredients.length === 0 &&
        acceptedInferredIngredients.length === 0);
    const skippedTastes =
      options?.skipAll ||
      options?.skipTastes ||
      (selectedTastes.length === 0 && acceptedInferredTastes.length === 0);

    try {
      const res = await intelligenceApi.generateDishCompareReport({
        dishIds,
        selectedIngredients: options?.skipAll ? [] : selectedIngredients,
        selectedTastes: options?.skipAll ? [] : selectedTastes,
        acceptedInferredIngredients: options?.skipAll
          ? []
          : acceptedInferredIngredients,
        acceptedInferredTastes: options?.skipAll ? [] : acceptedInferredTastes,
        skippedIngredients,
        skippedTastes,
        useAiNarrative: false,
      });
      setReport(res);
      setStep("report");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not generate comparison report.",
      );
    } finally {
      setGeneratingReport(false);
    }
  }

  async function handleAddDishToCart(dishId: string, replaceCart = false) {
    setError(null);
    setCartFeedback(null);
    setAddingDishId(dishId);
    try {
      await addItem(dishId, 1, replaceCart);
      setReplacePromptDishId(null);
      setCartFeedback("Added dish to your cart.");
    } catch (err) {
      if (err instanceof ApiError && err.code === "CONFLICT") {
        setReplacePromptDishId(dishId);
      } else {
        setError(
          err instanceof ApiError ? err.message : "Could not add dish to cart.",
        );
      }
    } finally {
      setAddingDishId(null);
    }
  }

  function toggleItem(list: string[], value: string, setter: (v: string[]) => void) {
    setter(
      list.includes(value) ? list.filter((x) => x !== value) : [...list, value],
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:py-9">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to="/restaurants"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-sprout-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Browse restaurants &amp; menus
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-800 ring-1 ring-sprout-200">
              <ArrowLeftRight className="h-3.5 w-3.5 text-sprout-600" />
              Sprout Smart Dish Compare
            </div>
            {items.length > 0 && (
              <span className="rounded-full bg-surface-canvas px-2.5 py-1 text-xs font-semibold text-ink-700 ring-1 ring-surface-border">
                {items.length} dish{items.length === 1 ? "" : "es"} selected
              </span>
            )}
          </div>
          <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-ink-950 sm:text-3xl">
            Compare Dishes Across Restaurants
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Transparent side-by-side comparison backed by your safety profile,
            delivered order insights, and live catalogue data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cart && cart.itemCount > 0 && (
            <button
              type="button"
              onClick={openDrawer}
              className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-xs font-semibold text-ink-900 shadow-xs hover:bg-surface-canvas"
            >
              <ShoppingBag className="h-3.5 w-3.5 text-sprout-600" />
              Cart ({cart.itemCount})
            </button>
          )}
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearCompare}
              className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear all
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mt-5">
          <Alert variant="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      {cartFeedback && (
        <div className="mt-5">
          <Alert
            variant="success"
            message={cartFeedback}
            onDismiss={() => setCartFeedback(null)}
          />
        </div>
      )}

      {replacePromptDishId && (
        <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <p className="font-bold">Replace existing cart?</p>
          <p className="mt-1">
            Your cart currently holds items from another restaurant. Single-restaurant
            ordering applies. Replace your current cart with this dish?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleAddDishToCart(replacePromptDishId, true)}
              className="rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
            >
              Replace Cart &amp; Add
            </button>
            <button
              type="button"
              onClick={() => setReplacePromptDishId(null)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-950"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Empty or single dish state */}
      {items.length < 2 ? (
        <section className="mt-6 rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center shadow-card">
          <ArrowLeftRight className="mx-auto h-9 w-9 text-sprout-600" />
          <h2 className="mt-3 font-display text-lg font-bold text-ink-950">
            {items.length === 0
              ? "Your comparison basket is empty"
              : "Select at least 1 more dish to compare"}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-500">
            Click the compact <strong>Compare</strong> button on any dish across
            restaurant menus, favorites, or AI Hub recommendations. You can compare
            dishes from different restaurants together.
          </p>

          {items.length === 1 && (
            <div className="mx-auto mt-4 flex max-w-md items-center justify-between gap-3 rounded-2xl border border-surface-border bg-surface-canvas p-3 text-left text-xs">
              <div className="min-w-0">
                <p className="truncate font-bold text-ink-950">
                  {items[0]!.name}
                </p>
                <p className="truncate text-ink-500">
                  {items[0]!.restaurantName} · ₹{items[0]!.price}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeDish(items[0]!.id)}
                className="shrink-0 rounded-lg px-2 py-1 text-rose-600 hover:bg-rose-50"
              >
                Remove
              </button>
            </div>
          )}

          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link
              to="/restaurants"
              className="rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700"
            >
              Browse Restaurants
            </Link>
            <Link
              to="/explore"
              className="rounded-xl border border-surface-border bg-white px-4 py-2 text-xs font-semibold text-ink-900 hover:bg-surface-canvas"
            >
              Explore AI Hub
            </Link>
          </div>
        </section>
      ) : loadingPrepare ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-3xl border border-surface-border bg-white p-12 shadow-card">
          <Loader2 className="h-7 w-7 animate-spin text-sprout-600" />
          <p className="mt-3 text-sm font-medium text-ink-600">
            Checking safety guardrails, catalogue data, and order history...
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {/* Selected Dishes Strip */}
          <section className="rounded-2xl border border-surface-border bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold tracking-wide text-ink-700 uppercase">
                Selected Dishes ({items.length})
              </p>
              {step === "report" && (
                <button
                  type="button"
                  onClick={() => setStep("preferences")}
                  className="text-xs font-semibold text-sprout-700 hover:underline"
                >
                  ← Return to preference customization
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="inline-flex items-center gap-2 rounded-xl border border-surface-border bg-surface-canvas px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-ink-950">{item.name}</span>
                  <span className="text-ink-500">
                    {item.restaurantName} · ₹{item.price}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeDish(item.id)}
                    aria-label={`Remove ${item.name} from comparison`}
                    className="rounded p-0.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Mandatory Guardrails Notice */}
          {prepared && (
            <section className="rounded-2xl border border-sprout-200 bg-sprout-50/70 p-4 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-semibold text-sprout-900">
                <ShieldCheck className="h-4 w-4 text-sprout-700" />
                <span>Mandatory Safety Guardrails Always Enforced</span>
              </div>
              <p className="mt-1 text-ink-700">
                {prepared.profileGuardrails.authenticated ? (
                  <>
                    Profile Diet:{" "}
                    <strong>{prepared.profileGuardrails.diet}</strong> · Blocked
                    Allergens:{" "}
                    <strong>
                      {prepared.profileGuardrails.allergens.length > 0
                        ? prepared.profileGuardrails.allergens.join(", ")
                        : "none"}
                    </strong>{" "}
                    · Budget Cap:{" "}
                    <strong>₹{prepared.profileGuardrails.budget}</strong>.
                    Skipping optional comparison preferences never disables
                    dietary, allergen, or safety checks.
                  </>
                ) : (
                  <>
                    Comparing as guest. Sign in so Sprout applies your saved
                    dietary mode, allergen restrictions, budget, and past order
                    insights automatically.
                  </>
                )}
              </p>
            </section>
          )}

          {/* STEP 1: Adaptive Preference Collection */}
          {step === "preferences" && prepared && (
            <section className="space-y-5 rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-surface-border pb-4">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-dome-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-dome-600 ring-1 ring-sky-dome-200">
                    Optional Customization
                  </span>
                  <h2 className="mt-1.5 font-display text-xl font-bold text-ink-950">
                    Personalize Your Dish Comparison
                  </h2>
                  <p className="mt-1 text-xs text-ink-500">
                    We can make this comparison more relevant by understanding
                    your missing optional preferences:{" "}
                    <strong>Ingredient Preferences</strong> and{" "}
                    <strong>Taste Preferences</strong> — or skip straight to
                    comparing now.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={generatingReport}
                  onClick={() => void runReport({ skipAll: true })}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-surface-border bg-surface-canvas px-4 py-2 text-xs font-bold text-ink-900 transition hover:border-sprout-400 hover:bg-sprout-50 disabled:opacity-60"
                >
                  <SkipForward className="h-3.5 w-3.5 text-sprout-700" />
                  Skip &amp; Continue
                </button>
              </div>

              {/* Previous Delivered Order Suggestions */}
              <div className="rounded-2xl border border-surface-border bg-surface-canvas/70 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-ink-950">
                  <History className="h-4 w-4 text-sprout-600" />
                  <span>Previous Order Insights</span>
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                    Inferred (Unconfirmed)
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-ink-700">
                  {prepared.orderInferredSuggestions.summary}
                </p>

                {(prepared.orderInferredSuggestions.suggestedIngredients.length >
                  0 ||
                  prepared.orderInferredSuggestions.suggestedTastes.length >
                    0) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {prepared.orderInferredSuggestions.suggestedIngredients.map(
                      (sug) => {
                        const accepted = acceptedInferredIngredients.includes(
                          sug.id,
                        );
                        return (
                          <button
                            key={`inf-ing-${sug.id}`}
                            type="button"
                            onClick={() =>
                              toggleItem(
                                acceptedInferredIngredients,
                                sug.id,
                                setAcceptedInferredIngredients,
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                              accepted
                                ? "border-sprout-600 bg-sprout-50 text-sprout-900"
                                : "border-surface-border bg-white text-ink-700 hover:border-sprout-400"
                            }`}
                          >
                            {accepted && <Check className="h-3 w-3" />}
                            <span>
                              {accepted ? "Using suggestion:" : "Accept:"}{" "}
                              {sug.label}
                            </span>
                            <span className="text-[10px] text-ink-500">
                              ({sug.orderCount}× ordered)
                            </span>
                          </button>
                        );
                      },
                    )}
                    {prepared.orderInferredSuggestions.suggestedTastes.map(
                      (sug) => {
                        const accepted = acceptedInferredTastes.includes(
                          sug.id,
                        );
                        return (
                          <button
                            key={`inf-taste-${sug.id}`}
                            type="button"
                            onClick={() =>
                              toggleItem(
                                acceptedInferredTastes,
                                sug.id,
                                setAcceptedInferredTastes,
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                              accepted
                                ? "border-sprout-600 bg-sprout-50 text-sprout-900"
                                : "border-surface-border bg-white text-ink-700 hover:border-sprout-400"
                            }`}
                          >
                            {accepted && <Check className="h-3 w-3" />}
                            <span>
                              {accepted ? "Using taste:" : "Accept taste:"}{" "}
                              {sug.label}
                            </span>
                          </button>
                        );
                      },
                    )}
                  </div>
                )}
              </div>

              {/* Ingredient Preferences (Optional) */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-bold text-ink-950">
                      Ingredient Preferences{" "}
                      <span className="text-xs font-normal text-ink-500">
                        (Optional — catalogue-supported keywords)
                      </span>
                    </h3>
                  </div>
                  {selectedIngredients.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIngredients([])}
                      className="text-[11px] font-semibold text-ink-500 hover:text-rose-600"
                    >
                      Clear selection
                    </button>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {prepared.availableIngredientOptions.map((opt) => {
                    const active = selectedIngredients.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          toggleItem(
                            selectedIngredients,
                            opt.id,
                            setSelectedIngredients,
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "border-sprout-600 bg-sprout-600 text-white"
                            : "border-surface-border bg-white text-ink-700 hover:border-sprout-400"
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Taste Preferences (Optional) */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-ink-950">
                    Taste Preferences{" "}
                    <span className="text-xs font-normal text-ink-500">
                      (Optional)
                    </span>
                  </h3>
                  {selectedTastes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTastes([])}
                      className="text-[11px] font-semibold text-ink-500 hover:text-rose-600"
                    >
                      Clear selection
                    </button>
                  )}
                </div>
                <div className="mt-2.5 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {prepared.availableTasteOptions.map((opt) => {
                    const active = selectedTastes.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          toggleItem(selectedTastes, opt.id, setSelectedTastes)
                        }
                        className={`rounded-xl border p-2.5 text-left transition ${
                          active
                            ? "border-sprout-600 bg-sprout-50 ring-2 ring-sprout-500/20"
                            : "border-surface-border bg-white hover:border-sprout-300"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-ink-950">
                          <span>{opt.label}</span>
                          {active && (
                            <Check className="h-3.5 w-3.5 text-sprout-600" />
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-ink-500">
                          {opt.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-border pt-4">
                <p className="text-xs text-ink-500">
                  Selected:{" "}
                  <strong>
                    {selectedIngredients.length +
                      acceptedInferredIngredients.length}
                  </strong>{" "}
                  ingredient(s) ·{" "}
                  <strong>
                    {selectedTastes.length + acceptedInferredTastes.length}
                  </strong>{" "}
                  taste(s)
                </p>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={generatingReport}
                    onClick={() => void runReport({ skipAll: true })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-white px-4 py-2.5 text-xs font-semibold text-ink-800 hover:bg-surface-canvas disabled:opacity-60"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Skip &amp; Continue
                  </button>

                  <button
                    type="button"
                    disabled={generatingReport}
                    onClick={() => void runReport()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sprout-600 px-5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-sprout-700 disabled:opacity-60"
                  >
                    {generatingReport ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Final Compare Report
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* STEP 2: Final Comparison Report */}
          {step === "report" && report && (
            <div className="space-y-6">
              {/* Overall Recommendation Hero Card */}
              <section className="rounded-3xl border border-sprout-300 bg-white p-5 shadow-card sm:p-7">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-3xl">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-100 px-3 py-1 text-xs font-bold text-sprout-900">
                      <Trophy className="h-3.5 w-3.5 text-sprout-700" />
                      Sprout Final Recommendation
                    </div>
                    <h2 className="mt-2.5 font-display text-xl font-extrabold text-ink-950 sm:text-2xl">
                      {report.recommendation.dishName
                        ? `${report.recommendation.dishName} — ${report.recommendation.restaurantName}`
                        : "No Safe Dish Recommendation Available"}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-ink-700">
                      {report.recommendation.explanation}
                    </p>
                  </div>

                  {report.recommendation.dishId && (
                    <div className="flex flex-wrap gap-2">
                      {user && (
                        <button
                          type="button"
                          disabled={addingDishId === report.recommendation.dishId}
                          onClick={() =>
                            void handleAddDishToCart(
                              report.recommendation.dishId!,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-sprout-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
                        >
                          {addingDishId === report.recommendation.dishId ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <ShoppingBag className="h-4 w-4" />
                          )}
                          Add Recommended to Cart
                        </button>
                      )}
                      {report.recommendation.restaurantId && (
                        <Link
                          to={`/restaurants/${encodeURIComponent(report.recommendation.restaurantId)}`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-surface-canvas px-4 py-2.5 text-xs font-semibold text-ink-900 hover:bg-white"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          View Menu
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                {/* Recommendation Transparency Breakdown */}
                <div className="mt-5 grid gap-3 border-t border-surface-border pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl bg-surface-canvas p-3">
                    <p className="font-bold text-ink-950">Mandatory Guardrails</p>
                    <ul className="mt-1 space-y-0.5 text-ink-700">
                      {report.recommendation.mandatoryGuardrailsApplied.map(
                        (item) => (
                          <li key={item}>• {item}</li>
                        ),
                      )}
                    </ul>
                  </div>

                  <div className="rounded-2xl bg-surface-canvas p-3">
                    <p className="font-bold text-ink-950">
                      Confirmed Preferences
                    </p>
                    {report.recommendation.confirmedCriteria.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-ink-700">
                        {report.recommendation.confirmedCriteria.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-ink-500">
                        None selected (skipped optional selection).
                      </p>
                    )}
                  </div>

                  <div className="rounded-2xl bg-surface-canvas p-3">
                    <p className="font-bold text-ink-950">
                      Inferred From Orders
                    </p>
                    {report.recommendation.inferredCriteria.length > 0 ? (
                      <ul className="mt-1 space-y-0.5 text-ink-700">
                        {report.recommendation.inferredCriteria.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1 text-ink-500">
                        No delivered-order pattern applied.
                      </p>
                    )}
                  </div>

                  <div className="rounded-2xl bg-surface-canvas p-3">
                    <p className="font-bold text-ink-950">Unavailable Data</p>
                    <ul className="mt-1 space-y-0.5 text-ink-600">
                      {report.recommendation.unavailableData.map((item) => (
                        <li key={item}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>

              {/* Category-Wise Winners */}
              <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6">
                <h2 className="font-display text-lg font-bold text-ink-950">
                  Category-Wise Breakdown
                </h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {report.categoryWinners.map((cw) => (
                    <div
                      key={cw.category}
                      className={`rounded-2xl border p-4 ${
                        cw.sufficientData
                          ? "border-surface-border bg-surface-canvas/60"
                          : "border-dashed border-surface-border bg-surface-canvas/30"
                      }`}
                    >
                      <p className="text-[11px] font-bold tracking-wide text-sprout-700 uppercase">
                        {cw.category}
                      </p>
                      <p className="mt-1 font-display text-sm font-bold text-ink-950">
                        {cw.headline}
                      </p>
                      <p className="mt-1 text-xs text-ink-600">{cw.reason}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Responsive Side-by-Side Dish Cards (Desktop & Mobile friendly, zero wide overflow) */}
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-ink-950">
                    Detailed Dish Comparison ({report.dishes.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setStep("preferences")}
                    className="rounded-xl border border-surface-border bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
                  >
                    Edit Preferences
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {report.dishes.map((dish) => {
                    const img = resolveDishImage(dish.id, dish.name);
                    const isWinner =
                      report.recommendation.dishId === dish.id;
                    const isBusy = addingDishId === dish.id;

                    return (
                      <article
                        key={dish.id}
                        className={`flex flex-col justify-between rounded-3xl border bg-white p-5 shadow-card ${
                          isWinner
                            ? "border-sprout-500 ring-2 ring-sprout-500/20"
                            : dish.safeForProfile
                              ? "border-surface-border"
                              : "border-rose-300 bg-rose-50/20"
                        }`}
                      >
                        <div>
                          <div className="flex gap-3">
                            <SmartImage
                              src={img.src}
                              fallbackSrc={img.fallbackSrc}
                              alt={img.alt}
                              className="h-20 w-20 shrink-0 rounded-xl border border-surface-border"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <VegIndicator vegType={dish.vegType} />
                                  <h3 className="font-display text-base font-bold text-ink-950">
                                    {dish.name}
                                  </h3>
                                </div>
                                <span className="shrink-0 font-display text-base font-extrabold text-ink-950">
                                  ₹{dish.price}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs font-medium text-ink-500">
                                {dish.restaurant.name} · {dish.restaurant.cuisine}
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-surface-canvas px-2 py-0.5 font-medium text-ink-700">
                                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                  {dish.rating.toFixed(1)}
                                </span>
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-surface-canvas px-2 py-0.5 font-medium text-ink-700">
                                  <Flame className="h-3 w-3 text-amber-600" />
                                  Spice {dish.spiceLevel}/5
                                </span>
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-surface-canvas px-2 py-0.5 font-medium text-ink-700">
                                  <Clock className="h-3 w-3 text-ink-400" />
                                  {dish.prepMinutes}m
                                </span>
                                {dish.jainFriendly && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-sprout-50 px-2 py-0.5 font-medium text-sprout-700">
                                    <Leaf className="h-3 w-3" />
                                    Jain
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Safety / Diet / Allergen Status */}
                          <div className="mt-4 space-y-2 border-t border-surface-border pt-3 text-xs">
                            {dish.safeForProfile ? (
                              <div className="flex items-start gap-1.5 font-semibold text-sprout-700">
                                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Passes dietary, allergen &amp; availability checks
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-start gap-1.5 font-semibold text-rose-700">
                                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Blocked: {dish.exclusionReasons.join(" · ")}
                                </span>
                              </div>
                            )}

                            <div className="rounded-xl bg-surface-canvas p-2.5">
                              <p className="font-semibold text-ink-900">
                                Price Comparison
                              </p>
                              <p className="text-ink-600">
                                Actual price: ₹{dish.price}
                                {dish.safeForProfile && dish.relativePriceDiff > 0
                                  ? ` (+₹${dish.relativePriceDiff} vs lowest safe option)`
                                  : dish.safeForProfile
                                    ? " (lowest safe price in selection)"
                                    : ""}
                              </p>
                            </div>

                            <div className="rounded-xl bg-surface-canvas p-2.5">
                              <p className="font-semibold text-ink-900">
                                Allergen &amp; Ingredient Transparency
                              </p>
                              <p className="text-ink-600">
                                {dish.transparency.summary}
                              </p>
                              {(dish.matchedConfirmedIngredients.length > 0 ||
                                dish.matchedInferredIngredients.length > 0) && (
                                <p className="mt-1 font-medium text-sprout-700">
                                  Matched:{" "}
                                  {[
                                    ...dish.matchedConfirmedIngredients.map(
                                      (x) => `${x} (selected)`,
                                    ),
                                    ...dish.matchedInferredIngredients.map(
                                      (x) => `${x} (inferred)`,
                                    ),
                                  ].join(", ")}
                                </p>
                              )}
                            </div>

                            <div className="rounded-xl bg-surface-canvas p-2.5">
                              <p className="font-semibold text-ink-900">
                                Taste &amp; Spice Details
                              </p>
                              <p className="text-ink-600">{dish.tasteNote}</p>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-3">
                          <div className="flex flex-wrap items-center gap-2">
                            {user ? (
                              <button
                                type="button"
                                disabled={!dish.safeForProfile || isBusy}
                                onClick={() => void handleAddDishToCart(dish.id)}
                                className="inline-flex items-center gap-1 rounded-xl bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sprout-700 disabled:bg-slate-200 disabled:text-slate-400"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ShoppingBag className="h-3.5 w-3.5" />
                                )}
                                Add to Cart
                              </button>
                            ) : (
                              <Link
                                to="/login"
                                className="rounded-xl bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sprout-700"
                              >
                                Sign in to add
                              </Link>
                            )}

                            <Link
                              to={`/restaurants/${encodeURIComponent(dish.restaurant.id)}`}
                              className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-800 hover:bg-surface-canvas"
                            >
                              <Info className="h-3 w-3" />
                              Restaurant
                            </Link>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeDish(dish.id)}
                            aria-label={`Remove ${dish.name} from comparison`}
                            className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
