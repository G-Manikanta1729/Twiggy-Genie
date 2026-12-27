import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  applyCompareAddDish,
  applyCompareToggleDish,
} from "./dishCompareReducer";
import {
  DishCompareContext,
  MAX_COMPARE_DISHES,
  type CompareDishEntry,
} from "./dishCompareStore";
import { useAuth } from "./useAuth";

function storageKeyForUser(userId?: string | null): string {
  return `twiggy_smart_dish_compare_v1_${userId ?? "guest"}`;
}

function readStoredDishes(storageKey: string): CompareDishEntry[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const valid: CompareDishEntry[] = [];
    for (const entry of parsed) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof entry.id === "string" &&
        typeof entry.name === "string" &&
        typeof entry.restaurantId === "string" &&
        typeof entry.restaurantName === "string" &&
        typeof entry.price === "number" &&
        !seen.has(entry.id)
      ) {
        seen.add(entry.id);
        valid.push(entry as CompareDishEntry);
      }
    }
    return valid.slice(0, MAX_COMPARE_DISHES);
  } catch {
    return [];
  }
}

function DishCompareInner({
  storageKey,
  children,
}: {
  storageKey: string;
  children: ReactNode;
}) {
  const [items, setItems] = useState<CompareDishEntry[]>(() =>
    readStoredDishes(storageKey),
  );
  const itemsRef = useRef<CompareDishEntry[]>(items);
  const [limitWarning, setLimitWarning] = useState<string | null>(null);

  useEffect(() => {
    itemsRef.current = items;
    try {
      localStorage.setItem(storageKey, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [storageKey, items]);

  const selectedIds = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const isSelected = useCallback(
    (dishId: string) => selectedIds.has(dishId),
    [selectedIds],
  );

  const removeDish = useCallback((dishId: string) => {
    const next = itemsRef.current.filter((item) => item.id !== dishId);
    itemsRef.current = next;
    setItems(next);
    setLimitWarning(null);
  }, []);

  const addDish = useCallback((dish: CompareDishEntry) => {
    const outcome = applyCompareAddDish(itemsRef.current, dish);
    itemsRef.current = outcome.nextItems;
    setItems(outcome.nextItems);
    setLimitWarning(outcome.limitWarning);
    return { added: outcome.added, limitReached: outcome.limitReached };
  }, []);

  const toggleDish = useCallback((dish: CompareDishEntry) => {
    const outcome = applyCompareToggleDish(itemsRef.current, dish);
    itemsRef.current = outcome.nextItems;
    setItems(outcome.nextItems);
    setLimitWarning(outcome.limitWarning);
    return { added: outcome.added, limitReached: outcome.limitReached };
  }, []);

  const clearCompare = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
    setLimitWarning(null);
  }, []);

  const dismissLimitWarning = useCallback(() => setLimitWarning(null), []);

  const value = useMemo(
    () => ({
      items,
      count: items.length,
      isSelected,
      toggleDish,
      addDish,
      removeDish,
      clearCompare,
      limitWarning,
      dismissLimitWarning,
    }),
    [
      items,
      isSelected,
      toggleDish,
      addDish,
      removeDish,
      clearCompare,
      limitWarning,
      dismissLimitWarning,
    ],
  );

  return (
    <DishCompareContext.Provider value={value}>
      {children}
    </DishCompareContext.Provider>
  );
}

export function DishCompareProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const activeKey = storageKeyForUser(user?.id);

  // Re-keying isolates each authenticated/guest user's basket cleanly on login/logout
  return (
    <DishCompareInner key={activeKey} storageKey={activeKey}>
      {children}
    </DishCompareInner>
  );
}
