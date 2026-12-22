import { Check, Leaf, MapPin, ShieldAlert } from "lucide-react";
import {
  DIET_OPTIONS,
  KNOWN_ALLERGENS,
  SUPPORTED_CITIES,
  type DietType,
} from "../types/auth";

interface DietSelectorProps {
  value: DietType;
  onChange: (diet: DietType) => void;
  compact?: boolean;
}

export function DietSelector({
  value,
  onChange,
  compact = false,
}: DietSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Dietary preference"
      className={`grid gap-2.5 ${compact ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}
    >
      {DIET_OPTIONS.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`group flex items-start gap-3 rounded-xl border p-3 text-left transition ${
              selected
                ? "border-sprout-600 bg-sprout-50/80 ring-2 ring-sprout-500/20"
                : "border-surface-border bg-white hover:border-sprout-300 hover:bg-sprout-50/30"
            }`}
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                selected
                  ? "border-sprout-600 bg-sprout-600 text-white"
                  : "border-slate-300 bg-white"
              }`}
            >
              {selected ? (
                <Check className="h-3 w-3 stroke-[3]" />
              ) : (
                <span className={`h-2 w-2 rounded-full ${option.badgeColor}`} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-ink-900">
                  {option.label}
                </span>
                {option.value === "jain" && (
                  <Leaf className="h-3.5 w-3.5 text-sprout-600" />
                )}
              </div>
              <p className="mt-0.5 text-xs leading-snug text-ink-500">
                {option.description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

interface AllergenSelectorProps {
  selected: string[];
  onChange: (allergens: string[]) => void;
}

export function AllergenSelector({
  selected,
  onChange,
}: AllergenSelectorProps) {
  function toggle(allergen: string) {
    if (selected.includes(allergen)) {
      onChange(selected.filter((item) => item !== allergen));
    } else {
      onChange([...selected, allergen]);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {KNOWN_ALLERGENS.map((item) => {
          const active = selected.includes(item.value);
          return (
            <button
              key={item.value}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(item.value)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? "border-amber-400 bg-amber-50 text-amber-900 ring-2 ring-amber-400/20"
                  : "border-surface-border bg-white text-ink-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              {active && <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />}
              {item.label}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-ink-400">
        {selected.length === 0
          ? "No allergens selected. Select any ingredient Sprout must always block."
          : `Strictly blocking ${selected.length} allergen${selected.length === 1 ? "" : "s"} in future recommendations & orders.`}
      </p>
    </div>
  );
}

interface CitySelectProps {
  id: string;
  value: string;
  onChange: (city: string) => void;
}

export function CitySelect({ id, value, onChange }: CitySelectProps) {
  return (
    <div className="relative">
      <MapPin className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none rounded-xl border border-surface-border bg-white py-2.5 pr-9 pl-10 text-sm font-medium text-ink-900 transition outline-none focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
      >
        {SUPPORTED_CITIES.map((city) => (
          <option key={city} value={city}>
            {city}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-xs text-ink-400">
        ▾
      </span>
    </div>
  );
}
