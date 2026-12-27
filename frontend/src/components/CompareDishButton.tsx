import { ArrowLeftRight, Check } from "lucide-react";
import type { MouseEvent } from "react";
import type { CompareDishEntry } from "../context/dishCompareStore";
import { useDishCompare } from "../context/useDishCompare";

interface CompareDishButtonProps {
  dish: CompareDishEntry;
  compact?: boolean;
  className?: string;
}

export function CompareDishButton({
  dish,
  compact = false,
  className = "",
}: CompareDishButtonProps) {
  const { isSelected, toggleDish } = useDishCompare();
  const selected = isSelected(dish.id);

  function handleClick(e: MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    toggleDish(dish);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={selected}
      aria-label={
        selected
          ? `Remove ${dish.name} from compare list`
          : `Compare ${dish.name}`
      }
      title={selected ? "Click to remove from comparison" : "Add to Smart Dish Compare"}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600 ${
        compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-[11px]"
      } ${
        selected
          ? "border-sprout-500 bg-sprout-50 text-sprout-800 hover:bg-sprout-100"
          : "border-surface-border bg-white text-ink-700 hover:border-sprout-400 hover:bg-surface-canvas hover:text-sprout-700"
      } ${className}`}
    >
      {selected ? (
        <>
          <Check className="h-3 w-3 shrink-0" />
          <span>Added</span>
        </>
      ) : (
        <>
          <ArrowLeftRight className="h-3 w-3 shrink-0" />
          <span>Compare</span>
        </>
      )}
    </button>
  );
}
