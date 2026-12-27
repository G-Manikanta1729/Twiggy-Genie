import { createContext } from "react";
import {
  MAX_COMPARE_DISHES,
  type CompareDishEntry,
} from "./dishCompareReducer";

export { MAX_COMPARE_DISHES, type CompareDishEntry };

export interface DishCompareContextValue {
  items: CompareDishEntry[];
  count: number;
  isSelected: (dishId: string) => boolean;
  toggleDish: (dish: CompareDishEntry) => { added: boolean; limitReached?: boolean };
  addDish: (dish: CompareDishEntry) => { added: boolean; limitReached?: boolean };
  removeDish: (dishId: string) => void;
  clearCompare: () => void;
  limitWarning: string | null;
  dismissLimitWarning: () => void;
}

export const DishCompareContext = createContext<DishCompareContextValue | null>(
  null,
);
