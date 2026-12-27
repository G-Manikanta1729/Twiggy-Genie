import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { MAX_COMPARE_DISHES } from "../context/dishCompareStore";
import { useDishCompare } from "../context/useDishCompare";

export function DishCompareBasket() {
  const { items, count, removeDish, clearCompare, limitWarning, dismissLimitWarning } =
    useDishCompare();
  const [expanded, setExpanded] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  // Hide floating basket on the /compare workspace itself or when empty
  if (count === 0 || location.pathname.startsWith("/compare")) {
    return null;
  }

  const canRunFinalCompare = count >= 2;
  const distinctRestaurants = new Set(items.map((i) => i.restaurantId)).size;

  return (
    <div
      aria-label="Dish Comparison Basket"
      className="fixed bottom-[4.5rem] left-3 z-35 flex max-w-[calc(100vw-5.75rem)] flex-col items-start gap-2 sm:bottom-5 sm:left-5 sm:max-w-sm"
    >
      {limitWarning && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900 shadow-card">
          <span>{limitWarning}</span>
          <button
            type="button"
            onClick={dismissLimitWarning}
            aria-label="Dismiss compare limit warning"
            className="shrink-0 rounded p-0.5 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {expanded && (
        <section className="w-[min(21rem,calc(100vw-5.75rem))] rounded-2xl border border-surface-border bg-white p-3.5 shadow-elevated sm:w-88">
          <div className="flex items-center justify-between gap-2 border-b border-surface-border pb-2.5">
            <div>
              <h3 className="font-display text-xs font-bold text-ink-950">
                Compare Basket ({count}/{MAX_COMPARE_DISHES})
              </h3>
              <p className="text-[11px] text-ink-500">
                {distinctRestaurants > 1
                  ? `Across ${distinctRestaurants} restaurants`
                  : "Add dishes from any restaurant to compare"}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={clearCompare}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Collapse comparison basket"
                className="rounded-lg p-1 text-ink-400 hover:bg-surface-canvas hover:text-ink-900"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>

          <ul className="mt-2.5 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-surface-border bg-surface-canvas/70 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink-950">
                    {item.name}
                  </p>
                  <p className="truncate text-[11px] text-ink-500">
                    {item.restaurantName} · ₹{item.price}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeDish(item.id)}
                  aria-label={`Remove ${item.name} from comparison`}
                  className="shrink-0 rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-surface-border pt-2.5">
            {!canRunFinalCompare ? (
              <p className="text-[11px] font-medium text-ink-500">
                Select at least 1 more dish to run Final Compare.
              </p>
            ) : (
              <span className="text-[11px] font-medium text-sprout-700">
                Ready for personalized comparison
              </span>
            )}
            <button
              type="button"
              disabled={!canRunFinalCompare}
              onClick={() => {
                setExpanded(false);
                navigate("/compare");
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sprout-700 disabled:bg-slate-200 disabled:text-slate-400"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Final Compare
            </button>
          </div>
        </section>
      )}

      {/* Compact anchored pill */}
      <div className="flex items-center gap-1 rounded-2xl border border-sprout-300 bg-white/95 p-1 shadow-elevated backdrop-blur-md">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-ink-950 transition hover:bg-surface-canvas"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sprout-600 text-[11px] font-extrabold text-white">
            {count}
          </span>
          <ArrowLeftRight className="h-3.5 w-3.5 text-sprout-600" />
          <span className="hidden sm:inline">Compare</span>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-ink-400" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-ink-400" />
          )}
        </button>

        {canRunFinalCompare && (
          <button
            type="button"
            onClick={() => {
              setExpanded(false);
              navigate("/compare");
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-sprout-600 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sprout-700"
          >
            <Sparkles className="h-3 w-3" />
            <span>Final Compare</span>
          </button>
        )}
      </div>
    </div>
  );
}
