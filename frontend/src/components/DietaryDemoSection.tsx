import { CheckCircle2, Egg, Leaf, Sparkles, Utensils, XCircle } from "lucide-react";
import { useState } from "react";
import type { DietType } from "../types/auth";

interface DemoDish {
  name: string;
  category: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  note: Record<DietType, { allowed: boolean; reason: string }>;
}

const DEMO_PROFILES: Array<{
  id: DietType;
  label: string;
  summary: string;
}> = [
  {
    id: "veg",
    label: "Vegetarian",
    summary: "Allows vegetarian & dairy dishes. Excludes egg & meat.",
  },
  {
    id: "jain",
    label: "Jain",
    summary: "Allows only dishes explicitly marked Jain-friendly.",
  },
  {
    id: "eggetarian",
    label: "Eggetarian",
    summary: "Allows vegetarian and egg dishes. Excludes meat & seafood.",
  },
  {
    id: "nonveg",
    label: "Non-vegetarian",
    summary: "All dietary categories eligible unless blocked by allergens.",
  },
];

const DEMO_DISHES: DemoDish[] = [
  {
    name: "Jain Dal Tadka",
    category: "Pure Veg · Jain-friendly",
    vegType: "veg",
    jainFriendly: true,
    note: {
      veg: { allowed: true, reason: "Vegetarian & Jain-safe" },
      jain: { allowed: true, reason: "Explicitly Jain-friendly" },
      eggetarian: { allowed: true, reason: "Vegetarian eligible" },
      nonveg: { allowed: true, reason: "Eligible for all diets" },
    },
  },
  {
    name: "Paneer Tikka Bowl",
    category: "Vegetarian · Contains onion/garlic",
    vegType: "veg",
    jainFriendly: false,
    note: {
      veg: { allowed: true, reason: "Vegetarian eligible" },
      jain: { allowed: false, reason: "Not marked Jain-friendly" },
      eggetarian: { allowed: true, reason: "Vegetarian eligible" },
      nonveg: { allowed: true, reason: "Eligible for all diets" },
    },
  },
  {
    name: "Masala Egg Fried Rice",
    category: "Eggetarian · Contains egg",
    vegType: "egg",
    jainFriendly: false,
    note: {
      veg: { allowed: false, reason: "Blocked: contains egg" },
      jain: { allowed: false, reason: "Blocked: contains egg" },
      eggetarian: { allowed: true, reason: "Eggetarian eligible" },
      nonveg: { allowed: true, reason: "Eligible for all diets" },
    },
  },
  {
    name: "Coastal Prawn Curry",
    category: "Non-veg · Shellfish",
    vegType: "nonveg",
    jainFriendly: false,
    note: {
      veg: { allowed: false, reason: "Blocked: non-vegetarian" },
      jain: { allowed: false, reason: "Blocked: non-vegetarian" },
      eggetarian: { allowed: false, reason: "Blocked: non-vegetarian" },
      nonveg: { allowed: true, reason: "Eligible (unless shellfish-allergic)" },
    },
  },
];

function DishTypeIcon({ vegType }: { vegType: DemoDish["vegType"] }) {
  if (vegType === "veg") {
    return <Leaf className="h-4 w-4 text-sprout-600" aria-hidden="true" />;
  }
  if (vegType === "egg") {
    return <Egg className="h-4 w-4 text-amber-600" aria-hidden="true" />;
  }
  return <Utensils className="h-4 w-4 text-rose-600" aria-hidden="true" />;
}

export function DietaryDemoSection() {
  const [selectedProfile, setSelectedProfile] = useState<DietType>("veg");
  const activeMeta =
    DEMO_PROFILES.find((p) => p.id === selectedProfile) ?? DEMO_PROFILES[0];

  return (
    <section
      aria-labelledby="one-dish-heading"
      className="mt-14 rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8"
    >
      <div className="flex flex-col justify-between gap-4 border-b border-surface-border pb-6 lg:flex-row lg:items-end">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Interactive Concept Preview</span>
          </div>
          <h2
            id="one-dish-heading"
            className="mt-3 font-display text-2xl font-extrabold tracking-tight text-ink-950"
          >
            One Dish. Different Needs.
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            One dining experience. Personalized to your plate. Select a dietary
            profile below to see how Twiggy Genie evaluates dish eligibility.
          </p>
        </div>

        {/* Four Profile Tabs: 3 on first row, Non-vegetarian centered below */}
        <div
          role="tablist"
          aria-label="Dietary profile comparison"
          className="grid w-full max-w-md grid-cols-3 gap-2 lg:w-auto lg:min-w-[360px]"
        >
          {DEMO_PROFILES.map((profile, idx) => {
            const active = selectedProfile === profile.id;
            const isFourth = idx === 3;
            return (
              <button
                key={profile.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedProfile(profile.id)}
                className={`w-full rounded-xl px-2.5 py-2 text-center text-xs font-semibold transition sm:px-3.5 ${
                  isFourth ? "col-start-2" : ""
                } ${
                  active
                    ? "bg-sprout-600 text-white shadow-xs"
                    : "border border-surface-border bg-surface-canvas text-ink-700 hover:border-sprout-300 hover:bg-sprout-50/60"
                }`}
              >
                {profile.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeMeta && (
        <p className="mt-4 text-xs font-medium text-ink-500">
          <strong className="font-semibold text-ink-900">
            {activeMeta.label} rule:
          </strong>{" "}
          {activeMeta.summary}
        </p>
      )}

      {/* Compact 4-card visual comparison */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {DEMO_DISHES.map((dish) => {
          const status = dish.note[selectedProfile];
          return (
            <div
              key={dish.name}
              className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                status.allowed
                  ? "border-emerald-200 bg-emerald-50/35"
                  : "border-rose-200/80 bg-rose-50/30 opacity-85"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-surface-border bg-white">
                    <DishTypeIcon vegType={dish.vegType} />
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      status.allowed
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-rose-100 text-rose-800"
                    }`}
                  >
                    {status.allowed ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" />
                        Allowed
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3 w-3" />
                        Filtered
                      </>
                    )}
                  </span>
                </div>

                <h3 className="mt-3 font-display text-sm font-bold text-ink-950">
                  {dish.name}
                </h3>
                <p className="mt-0.5 text-[11px] text-ink-500">
                  {dish.category}
                </p>
              </div>

              <p
                className={`mt-3 border-t pt-2.5 text-xs font-medium ${
                  status.allowed
                    ? "border-emerald-200/70 text-emerald-800"
                    : "border-rose-200/70 text-rose-700"
                }`}
              >
                {status.reason}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
