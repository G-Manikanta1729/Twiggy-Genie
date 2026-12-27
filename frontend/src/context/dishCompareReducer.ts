export const MAX_COMPARE_DISHES = 6;

export interface CompareDishEntry {
  id: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  price: number;
  vegType?: string;
  spiceLevel?: number;
}

export function buildCompareLimitWarning(
  maxDishes = MAX_COMPARE_DISHES,
): string {
  return `You can compare up to ${maxDishes} dishes at a time. Remove one to add another.`;
}

export interface CompareMutationOutcome {
  nextItems: CompareDishEntry[];
  added: boolean;
  limitReached: boolean;
  limitWarning: string | null;
}

export function applyCompareAddDish(
  current: readonly CompareDishEntry[],
  dish: CompareDishEntry,
  maxDishes = MAX_COMPARE_DISHES,
): CompareMutationOutcome {
  if (current.some((item) => item.id === dish.id)) {
    return {
      nextItems: [...current],
      added: false,
      limitReached: false,
      limitWarning: null,
    };
  }
  if (current.length >= maxDishes) {
    return {
      nextItems: [...current],
      added: false,
      limitReached: true,
      limitWarning: buildCompareLimitWarning(maxDishes),
    };
  }
  return {
    nextItems: [...current, dish],
    added: true,
    limitReached: false,
    limitWarning: null,
  };
}

export function applyCompareToggleDish(
  current: readonly CompareDishEntry[],
  dish: CompareDishEntry,
  maxDishes = MAX_COMPARE_DISHES,
): CompareMutationOutcome {
  if (current.some((item) => item.id === dish.id)) {
    return {
      nextItems: current.filter((item) => item.id !== dish.id),
      added: false,
      limitReached: false,
      limitWarning: null,
    };
  }
  if (current.length >= maxDishes) {
    return {
      nextItems: [...current],
      added: false,
      limitReached: true,
      limitWarning: buildCompareLimitWarning(maxDishes),
    };
  }
  return {
    nextItems: [...current, dish],
    added: true,
    limitReached: false,
    limitWarning: null,
  };
}
