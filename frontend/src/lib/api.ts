import type { CartView, Order, OrderPreview } from "../types/cart";
import type {
  RestaurantMenuResponse,
  RestaurantsListResponse,
} from "../types/restaurant";
import type {
  Address,
  AddressPayload,
  AuthResponse,
  LoginPayload,
  ProfileResponse,
  RegisterPayload,
  UpdateProfilePayload,
  User,
} from "../types/auth";

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "")
  .trim()
  .replace(/\/+$/, "");
const TOKEN_KEY = "twiggy_genie_token";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ field: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Array<{ field: string; message: string }>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage access failures (e.g., strict private mode)
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  auth = true,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (auth) {
    const token = getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers,
  });

  let payload: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    payload = await response.json();
  }

  if (!response.ok) {
    const errObj =
      payload &&
      typeof payload === "object" &&
      "error" in payload &&
      payload.error &&
      typeof payload.error === "object"
        ? (payload.error as {
            code?: string;
            message?: string;
            details?: Array<{ field: string; message: string }>;
          })
        : null;

    if (response.status === 401 && auth && unauthorizedHandler) {
      unauthorizedHandler();
    }

    throw new ApiError(
      response.status,
      errObj?.code ?? "REQUEST_FAILED",
      errObj?.message ?? `Request failed (${response.status})`,
      errObj?.details,
    );
  }

  return payload as T;
}

export const authApi = {
  register: (data: RegisterPayload) =>
    request<AuthResponse>(
      "/api/auth/register",
      { method: "POST", body: JSON.stringify(data) },
      false,
    ),

  login: (data: LoginPayload) =>
    request<AuthResponse>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify(data) },
      false,
    ),

  logout: () => request<{ message: string }>("/api/auth/logout", { method: "POST" }),

  getMe: () => request<ProfileResponse>("/api/auth/me"),

  updateProfile: (data: UpdateProfilePayload) =>
    request<{ user: User }>("/api/profile", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  listAddresses: () => request<{ addresses: Address[] }>("/api/profile/addresses"),

  createAddress: (data: AddressPayload) =>
    request<{ address: Address }>("/api/profile/addresses", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateAddress: (id: string, data: Partial<AddressPayload>) =>
    request<{ address: Address }>(`/api/profile/addresses/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  deleteAddress: (id: string) =>
    request<{ message: string }>(`/api/profile/addresses/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export const restaurantApi = {
  getMetadata: () =>
    request<{ cities: string[]; cuisines: string[] }>(
      "/api/restaurants/metadata",
      {},
      true,
    ),

  list: (params: {
    q?: string;
    city?: string;
    cuisine?: string;
    minRating?: number;
    maxPrice?: number;
    onlyOpen?: boolean;
    vegOnly?: boolean;
    jainOnly?: boolean;
    respectProfile?: boolean;
    sortBy?: string;
    page?: number;
    limit?: number;
  }) =>
    request<RestaurantsListResponse>(
      `/api/restaurants${buildQuery(params)}`,
      {},
      true,
    ),

  getMenu: (
    restaurantId: string,
    params: {
      q?: string;
      vegType?: string;
      jainOnly?: boolean;
      maxSpice?: number;
      maxPrice?: number;
      respectProfile?: boolean;
      onlySafe?: boolean;
      sortBy?: string;
    } = {},
  ) =>
    request<RestaurantMenuResponse>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu${buildQuery(params)}`,
      {},
      true,
    ),
};

export const cartApi = {
  get: () => request<{ cart: CartView }>("/api/cart"),

  addItem: (data: { dishId: string; quantity?: number; replaceCart?: boolean }) =>
    request<{ cart: CartView }>("/api/cart/items", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateItem: (dishId: string, quantity: number) =>
    request<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: "PATCH",
      body: JSON.stringify({ quantity }),
    }),

  removeItem: (dishId: string) =>
    request<{ cart: CartView }>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: "DELETE",
    }),

  clear: () => request<{ cart: CartView }>("/api/cart", { method: "DELETE" }),
};

export const orderApi = {
  preview: (addressId?: string) =>
    request<{ preview: OrderPreview }>("/api/orders/preview", {
      method: "POST",
      body: JSON.stringify(addressId ? { addressId } : {}),
    }),

  place: (data: {
    confirmationId: string;
    addressId?: string;
    confirmHighValue?: boolean;
  }) =>
    request<{ order: Order }>("/api/orders", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  list: () =>
    request<{ orders: Order[]; fastForwardEnabled?: boolean }>("/api/orders"),

  get: (id: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}`),

  cancel: (id: string, reason?: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  advance: (id: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/advance`, {
      method: "POST",
    }),
};

export interface SproutToolTrace {
  id: string;
  tool: string;
  args: unknown;
  ok: boolean;
  summary: string;
  data?: unknown;
  error?: string;
}

export interface SproutMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTraces?: SproutToolTrace[] | null;
  followUps?: string[];
  createdAt?: string;
}

export interface SproutConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export type SproutUiAction =
  | { type: "SET_HUB_TAB"; tab: "planner" | "ingredients" | "moods" | "arena" | "optimizer" }
  | { type: "SET_MEAL_PLAN"; plan: unknown }
  | { type: "SET_INGREDIENTS_RESULTS"; ingredients: string[]; items: unknown[] }
  | { type: "SET_MOOD_RESULTS"; moodId: string; items: unknown[] }
  | { type: "SET_ARENA_RESULTS"; comparison: unknown }
  | { type: "SET_BUDGET_OPTIMIZER"; mode: "discover" | "optimize_cart"; result: unknown };

export type SproutSseEvent =
  | { type: "session"; conversationId: string }
  | { type: "tool_start"; id: string; tool: string; args: unknown }
  | { type: "tool_result"; trace: SproutToolTrace }
  | { type: "navigate"; path: string }
  | { type: "ui_action"; action: SproutUiAction }
  | { type: "follow_ups"; suggestions: string[] }
  | { type: "profile_updated" }
  | { type: "stream_reset"; reason?: string }
  | { type: "token"; content: string }
  | {
      type: "done";
      conversationId: string;
      message: string;
      toolTraces: SproutToolTrace[];
      followUps?: string[];
    }
  | { type: "error"; message: string };

export interface ContextualRecommendationItem {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  city: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  rating: number;
  reason: string;
}

export interface ContextualRecommendationsResponse {
  city: string;
  knownCity: boolean;
  timeContext: { hour: number; period: string; label: string };
  weather: {
    city: string;
    temperatureC: number;
    weatherCode: number;
    condition: string;
    label: string;
    source: string;
    locationSource?: "address_coordinates" | "city_fallback";
  } | null;
  weatherStatus: "live" | "unavailable";
  weatherInsight?: string | null;
  weatherLocationSource?: "address_coordinates" | "city_fallback" | null;
  items: ContextualRecommendationItem[];
}

export interface GroupOrderSummary {
  id: string;
  shareCode: string;
  status: "OPEN" | "LOCKED" | "CHECKED_OUT" | "EXPIRED" | "CANCELLED";
  expiresAt: string;
  orderId: string | null;
  requiresHighValueApproval: boolean;
  callerParticipant?: {
    id: string;
    displayName: string;
    isOrganizer: boolean;
  } | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rating: number;
  };
  participants: Array<{
    id: string;
    displayName: string;
    isOrganizer: boolean;
    joinedAt: string;
  }>;
  items: Array<{
    id: string;
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    vegType: string;
    jainFriendly: boolean;
    participantId: string;
    participantName: string;
  }>;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
}

export const recommendationsApi = {
  getContextual: (params: { city?: string; limit?: number } = {}) =>
    request<ContextualRecommendationsResponse>(
      `/api/recommendations/contextual${buildQuery(params)}`,
      {},
      true,
    ),
};

export const groupOrderApi = {
  create: (restaurantId: string) =>
    request<{
      group: GroupOrderSummary;
      participantToken: string;
      participantId: string;
      sharePath: string;
    }>("/api/group-orders", {
      method: "POST",
      body: JSON.stringify({ restaurantId }),
    }),

  get: (shareCode: string, participantToken?: string) =>
    request<{ group: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}`,
      {
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
      },
      true,
    ),

  join: (shareCode: string, displayName?: string) =>
    request<{
      participant: {
        participantId: string;
        participantToken: string;
        displayName: string;
        isOrganizer: boolean;
      };
    }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/join`,
      {
        method: "POST",
        body: JSON.stringify({ displayName }),
      },
      true,
    ),

  addItem: (
    shareCode: string,
    data: { dishId: string; quantity?: number },
    participantToken?: string,
  ) =>
    request<{ group: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/items`,
      {
        method: "POST",
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
        body: JSON.stringify(data),
      },
      true,
    ),

  updateItem: (
    shareCode: string,
    itemId: string,
    quantity: number,
    participantToken?: string,
  ) =>
    request<{ group: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/items/${encodeURIComponent(itemId)}`,
      {
        method: "PATCH",
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
        body: JSON.stringify({ quantity }),
      },
      true,
    ),

  lock: (shareCode: string, locked: boolean) =>
    request<{ group: GroupOrderSummary }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/lock`,
      { method: "POST", body: JSON.stringify({ locked }) },
    ),

  checkout: (shareCode: string, confirmHighValue = false) =>
    request<{ order: Order }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/checkout`,
      { method: "POST", body: JSON.stringify({ confirmHighValue }) },
    ),

  getPoll: (shareCode: string) =>
    request<{ poll: GroupPollSummary | null }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll`,
      {},
      false,
    ),

  startPoll: (
    shareCode: string,
    data: {
      title?: string;
      options?: Array<{
        label: string;
        cuisine?: string;
        restaurantId?: string;
      }>;
    } = {},
  ) =>
    request<{ poll: GroupPollSummary; resumed?: boolean }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll`,
      { method: "POST", body: JSON.stringify(data) },
    ),

  votePoll: (
    shareCode: string,
    data: {
      optionId: string;
      preferredDiet?: "veg" | "jain" | "eggetarian" | "nonveg";
      preferredBudget?: number;
      preferredSpice?: number;
    },
    participantToken?: string,
  ) =>
    request<{ poll: GroupPollSummary }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/vote`,
      {
        method: "POST",
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
        body: JSON.stringify(data),
      },
      true,
    ),

  finalizePoll: (
    shareCode: string,
    data: { restaurantId?: string; confirmReplaceCart?: boolean } = {},
  ) =>
    request<{ poll: GroupPollSummary }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/finalize`,
      { method: "POST", body: JSON.stringify(data) },
    ),
};

export interface GroupPollSummary {
  id: string;
  title: string;
  status: "OPEN" | "CLOSED" | "FINALIZED";
  winningOptionId: string | null;
  selectedRestaurantId: string | null;
  totalParticipants: number;
  votedCount: number;
  everyoneVoted: boolean;
  participantStatus: Array<{
    displayName: string;
    isOrganizer: boolean;
    hasVoted: boolean;
  }>;
  options: Array<{
    id: string;
    label: string;
    cuisine: string | null;
    restaurantId: string | null;
    voteCount: number;
    voters: string[];
  }>;
  collectivePreferences: {
    diet: string;
    maxBudget: number;
    avgSpice: number | null;
  };
  recommendedRestaurants: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    safeDishesCount: number;
    minDishPrice: number;
  }>;
  sproutSummary: string;
}

export interface FoodPassportResponse {
  stats: {
    completedOrdersCount: number;
    restaurantsVisitedCount: number;
    cuisinesExploredCount: number;
    dishesTriedCount: number;
    spicyDishesCount: number;
  };
  restaurantsVisited: Array<{
    restaurantId: string;
    name: string;
    cuisine: string;
    city: string;
    rating: number;
    orderCount: number;
    lastVisitedAt: string;
  }>;
  cuisinesExplored: Array<{ cuisine: string; orderCount: number }>;
  mostOrderedDishes: Array<{
    dishId: string;
    dishName: string;
    totalQuantity: number;
    orderCount: number;
    spiceLevel: number | null;
  }>;
  recentActivity: Array<{
    orderId: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    deliveredAt: string;
    itemCount: number;
    totalAmount: number;
  }>;
  achievements: Array<{
    key: string;
    title: string;
    description: string;
    current: number;
    target: number;
    progressPct: number;
    unlocked: boolean;
    earnedAt: string | null;
  }>;
  discoverySuggestions: {
    newCuisines: string[];
    newRestaurants: Array<{
      id: string;
      name: string;
      cuisine: string;
      city: string;
      rating: number;
    }>;
  };
}

export const passportApi = {
  get: () => request<{ passport: FoodPassportResponse }>("/api/passport"),
};

export interface FavoritesOverviewResponse {
  restaurants: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    isOpen: boolean;
    priceBand: number;
    savedAt: string;
  }>;
  dishes: Array<{
    id: string;
    name: string;
    price: number;
    vegType: string;
    jainFriendly: boolean;
    spiceLevel: number;
    rating: number;
    restaurant: { id: string; name: string; city: string; isOpen: boolean };
    available: boolean;
    safety: { safe: boolean; reasons: string[] };
    savedAt: string;
  }>;
  followedRestaurants: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    openHours: string;
    followedAt: string;
  }>;
  alertsTriggered: Array<{ restaurantId: string; restaurantName: string }>;
}

export interface ReorderPlan {
  orderId: string;
  restaurant: { id: string; name: string; isOpen: boolean };
  canReorder: boolean;
  eligibleItems: Array<{
    dishId: string;
    dishName: string;
    quantity: number;
    historicalUnitPrice: number;
    currentUnitPrice: number;
    currentLineTotal: number;
    priceChanged: boolean;
  }>;
  excludedItems: Array<{
    dishId: string;
    dishName: string;
    reason: string;
  }>;
  currentSubtotal: number;
  currentDeliveryFee: number;
  currentTotal: number;
}

export const favoritesApi = {
  list: () => request<FavoritesOverviewResponse>("/api/favorites"),
  addRestaurant: (id: string) =>
    request<{ ok: boolean }>(`/api/favorites/restaurants/${encodeURIComponent(id)}`, {
      method: "POST",
    }),
  removeRestaurant: (id: string) =>
    request<{ ok: boolean }>(`/api/favorites/restaurants/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  addDish: (id: string) =>
    request<{ ok: boolean }>(`/api/favorites/dishes/${encodeURIComponent(id)}`, {
      method: "POST",
    }),
  removeDish: (id: string) =>
    request<{ ok: boolean }>(`/api/favorites/dishes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  follow: (id: string) =>
    request<{ ok: boolean; isOpen: boolean }>(
      `/api/favorites/follow/${encodeURIComponent(id)}`,
      { method: "POST" },
    ),
  unfollow: (id: string) =>
    request<{ ok: boolean }>(`/api/favorites/follow/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  previewReorder: (orderId: string) =>
    request<{ plan: ReorderPlan }>(
      `/api/favorites/reorder/${encodeURIComponent(orderId)}`,
    ),
  executeReorder: (orderId: string, replaceCart = false) =>
    request<{
      cart: CartView;
      reorderedCount: number;
      excludedItems: Array<{ dishId: string; dishName: string; reason: string }>;
    }>(`/api/favorites/reorder/${encodeURIComponent(orderId)}`, {
      method: "POST",
      body: JSON.stringify({ replaceCart }),
    }),
};

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  orderId: string | null;
  restaurantId: string | null;
  isRead: boolean;
  createdAt: string;
}

export const notificationsApi = {
  list: () =>
    request<{ notifications: NotificationItem[]; unreadCount: number }>(
      "/api/notifications",
    ),
  markRead: (id: string) =>
    request<{ ok: boolean }>(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      { method: "PATCH" },
    ),
  markAllRead: () =>
    request<{ ok: boolean }>("/api/notifications/read-all", { method: "POST" }),
};

export interface VerifiedReviewItem {
  id: string;
  userId: string;
  authorName: string;
  orderId: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  createdAt: string;
}

export const reviewsApi = {
  getRestaurantReviews: (restaurantId: string) =>
    request<{
      restaurantId: string;
      catalogueRating: number;
      verifiedAverageRating: number | null;
      verifiedReviewCount: number;
      reviews: VerifiedReviewItem[];
    }>(`/api/reviews/restaurants/${encodeURIComponent(restaurantId)}`, {}, false),
  submitRestaurantReview: (data: {
    orderId: string;
    rating: number;
    comment: string;
  }) =>
    request<{ review: VerifiedReviewItem }>("/api/reviews/restaurants", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deleteRestaurantReview: (reviewId: string) =>
    request<{ ok: boolean }>(
      `/api/reviews/restaurants/${encodeURIComponent(reviewId)}`,
      { method: "DELETE" },
    ),
  submitDishReview: (data: {
    orderId: string;
    dishId: string;
    rating: number;
    comment: string;
  }) =>
    request<{ review: VerifiedReviewItem }>("/api/reviews/dishes", {
      method: "POST",
      body: JSON.stringify(data),
    }),
};

export interface DiningSavingsResponse {
  totalSpent: number;
  completedOrdersCount: number;
  averageOrderValue: number;
  verifiedDiscountSavings: number;
  originalEligibleTotal: number;
  savingsNote: string;
  spendingByRestaurant: Array<{
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    totalSpent: number;
    orderCount: number;
  }>;
  spendingByMonth: Array<{
    month: string;
    totalSpent: number;
    orderCount: number;
  }>;
  spendingByCuisine: Array<{
    cuisine: string;
    totalSpent: number;
    orderCount: number;
  }>;
}

export const savingsApi = {
  get: () => request<{ summary: DiningSavingsResponse }>("/api/savings"),
};

export interface LearnedPreferencesResponse {
  explicitGuardrails: {
    diet: string;
    allergens: string[];
    budget: number;
    note: string;
  };
  likedDishes: Array<{
    dishId: string;
    dishName: string;
    restaurantName: string;
    cuisine: string;
    spiceLevel: number;
  }>;
  dislikedDishes: Array<{
    dishId: string;
    dishName: string;
    restaurantName: string;
  }>;
  repeatedDishes: Array<{
    dishId: string;
    dishName: string;
    orderCount: number;
  }>;
  inferredFavoriteCuisines: Array<{ cuisine: string; score: number }>;
  inferredSpicePreference: number | null;
}

export const preferencesApi = {
  getLearned: () =>
    request<{ learned: LearnedPreferencesResponse }>("/api/preferences"),
  submitFeedback: (dishId: string, liked: boolean) =>
    request<{ ok: boolean }>("/api/preferences/feedback", {
      method: "POST",
      body: JSON.stringify({ dishId, liked }),
    }),
  resetLearned: () =>
    request<{ ok: boolean }>("/api/preferences/learned", { method: "DELETE" }),
};

export interface GroupTasteCompatibility {
  shareCode: string;
  participantCount: number;
  collectiveDiet: string;
  collectiveAllergens: string[];
  lowestParticipantBudget: number;
  sharedCuisines: string[];
  compatibleRestaurants: Array<{
    restaurantId: string;
    name: string;
    cuisine: string;
    rating: number;
    compatibleDishCount: number;
    sampleSafeDishes: Array<{ id: string; name: string; price: number }>;
  }>;
  uncertaintyNote: string;
}

export const groupCompatibilityApi = {
  get: (shareCode: string) =>
    request<{ compatibility: GroupTasteCompatibility }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/compatibility`,
      {},
      false,
    ),
};

export interface GuidedPollMember {
  participantId: string;
  displayName: string;
  isOrganizer: boolean;
  preferencesStatus: "Not Started" | "In Progress" | "Completed";
  selectionStatus: "Not Started" | "In Progress" | "Completed";
  overallStatus: "Not Started" | "In Progress" | "Completed";
  selectionCount: number;
}

export interface GuidedPollSelectionItem {
  id: string;
  participantId: string;
  participantName: string;
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  restaurantOpen: boolean;
  vegType: string;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  isRecommendation: boolean;
  organizerApproved: boolean;
  addedToCart: boolean;
}

export interface GuidedPollAnalysis {
  generatedAt: string;
  strictestDiet: string;
  enforcedAllergens: string[];
  maxIndividualBudget: number;
  avgSpicePreference: number | null;
  mostPreferredCuisines: Array<{ cuisine: string; count: number }>;
  compatibleRestaurants: Array<{
    restaurantId: string;
    name: string;
    cuisine: string;
    rating: number;
    safeDishesCount: number;
  }>;
  popularDishes: Array<{
    dishId: string;
    name: string;
    restaurantName: string;
    totalQty: number;
    price: number;
  }>;
  recommendedDishes: Array<{
    dishId: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    price: number;
    vegType: string;
    spiceLevel: number;
    explanation: string;
  }>;
  estimatedGroupTotal: number;
  sproutNarrative: string;
  aiWarning: string | null;
  uncertaintyNote: string;
}

export interface GuidedPollStateResponse {
  poll: {
    id: string;
    title: string;
    status: "OPEN" | "CLOSED" | "FINALIZED";
    selectedRestaurantId: string;
    selectedRestaurantName: string;
    selectedCuisine: string;
    finalizedByName: string;
    finalizedAt: string | null;
    analysisSummary: GuidedPollAnalysis | null;
    estimatedGroupTotal: number;
    totalKnownGroupBudget: number;
    budgetStatus:
      | "Within Budget"
      | "Budget Exceeded"
      | "Budget Information Incomplete";
    hasPendingCartAdditions: boolean;
    allSelectionsAddedToCart: boolean;
  } | null;
  caller: {
    participantId: string;
    displayName: string;
    isOrganizer: boolean;
  };
  myPreferences?: {
    preferredCuisines: string[];
    preferredDiet: "veg" | "jain" | "eggetarian" | "nonveg" | null;
    preferredBudget: number | null;
    preferredSpice: number | null;
    additionalNotes: string | null;
    preferencesStep: number;
    preferencesCompleted: boolean;
    selectionsCompleted: boolean;
  } | null;
  members: GuidedPollMember[];
  mySelections?: GuidedPollSelectionItem[];
  mySelectionTotal?: number;
  otherSelections?: GuidedPollSelectionItem[];
  approvedRecommendations?: GuidedPollSelectionItem[];
}

export interface GuidedPollDishItem {
  id: string;
  name: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  rating: number;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
}

export const guidedPollApi = {
  getState: (shareCode: string, participantToken?: string) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/guided`,
      {
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
      },
      true,
    ),

  savePreferences: (
    shareCode: string,
    data: {
      preferredCuisines?: string[];
      preferredDiet?: "veg" | "jain" | "eggetarian" | "nonveg";
      preferredBudget?: number;
      preferredSpice?: number;
      additionalNotes?: string;
      preferencesStep?: number;
      complete?: boolean;
    },
    participantToken?: string,
  ) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/preferences`,
      {
        method: "PUT",
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
        body: JSON.stringify(data),
      },
      true,
    ),

  discoverDishes: (
    shareCode: string,
    params: { q?: string; cuisine?: string; restaurantId?: string; diet?: string },
    participantToken?: string,
  ) =>
    request<{ items: GuidedPollDishItem[]; appliedDiet: string }>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/dishes${buildQuery(params)}`,
      {
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
      },
      true,
    ),

  upsertSelection: (
    shareCode: string,
    data: { dishId: string; quantity: number },
    participantToken?: string,
  ) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/selections`,
      {
        method: "PUT",
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
        body: JSON.stringify(data),
      },
      true,
    ),

  completeSelections: (shareCode: string, participantToken?: string) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/selections/complete`,
      {
        method: "POST",
        headers: participantToken
          ? { "X-Participant-Token": participantToken }
          : undefined,
      },
      true,
    ),

  analyze: (shareCode: string) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/analyze`,
      { method: "POST" },
    ),

  approveRecommendation: (
    shareCode: string,
    data: { dishId: string; quantity?: number; approved: boolean },
  ) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/recommendations/approve`,
      { method: "POST", body: JSON.stringify(data) },
    ),

  reopen: (shareCode: string) =>
    request<GuidedPollStateResponse>(
      `/api/group-orders/${encodeURIComponent(shareCode)}/poll/reopen`,
      { method: "POST" },
    ),

  addToCart: (shareCode: string) =>
    request<{
      addedCount: number;
      alreadyAdded: boolean;
      group: GroupOrderSummary;
    }>(`/api/group-orders/${encodeURIComponent(shareCode)}/poll/add-to-cart`, {
      method: "POST",
    }),
};

export type MealSlot = "breakfast" | "lunch" | "evening_snacks" | "dinner";

export interface MealPlanResponse {
  plan: {
    city: string;
    totalBudget: number;
    dishSubtotal: number;
    uniqueRestaurants: number;
    estimatedDeliveryNote: string;
    remainingBudget: number;
    budgetUtilizationPct: number;
    meals: Array<{
      meal: MealSlot;
      label: string;
      allocatedBudget: number;
      dish: {
        id: string;
        name: string;
        price: number;
        vegType: string;
        jainFriendly: boolean;
        spiceLevel: number;
        rating: number;
        restaurantId: string;
        restaurantName: string;
        cuisine: string;
      } | null;
      note: string | null;
    }>;
  };
}

export interface IngredientMatchItem {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  price: number;
  vegType: string;
  spiceLevel: number;
  rating: number;
  matchedIngredients: string[];
  unconfirmedIngredients: string[];
  matchPercentage: number;
  matchClassification: string;
  note: string;
}

export interface MoodItem {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  price: number;
  vegType: string;
  spiceLevel: number;
  rating: number;
  explanation: string;
}

export interface ArenaComparisonResponse {
  priority: string;
  restaurants: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    isOpen: boolean;
    etaMinutes: number;
    deliveryChargeLabel: string;
    safeDishesCount: number;
    priceRangeDisplay: string;
    maxSpiceAvailable: number | null;
    topSafeDishes: Array<{
      id: string;
      name: string;
      price: number;
      vegType: string;
      spiceLevel: number;
    }>;
  }>;
  recommendation: {
    restaurantId: string;
    restaurantName: string;
    explanation: string;
  };
}

export interface BudgetDiscoverResponse {
  mode: "discover";
  targetBudget: number;
  message?: string;
  combo: {
    restaurantId: string;
    restaurantName: string;
    cuisine: string;
    items: Array<{
      dishId: string;
      dishName: string;
      price: number;
      quantity: number;
      rating: number;
      vegType: string;
      spiceLevel: number;
    }>;
    distinctDishCount: number;
    subtotal: number;
    deliveryFee: number;
    totalAmount: number;
    remainingBudget: number;
  } | null;
}

export interface BudgetCartOptimizeResponse {
  mode: "optimize_cart";
  requiresUserApproval: boolean;
  targetBudget: number;
  currentTotal: number;
  proposedSubtotal: number;
  proposedDeliveryFee: number;
  proposedTotal: number;
  remainingBudget: number;
  changes: Array<{
    dishId: string;
    dishName: string;
    currentQty: number;
    proposedQty: number;
    unitPrice: number;
  }>;
}

export interface DishComparePreparedDish {
  id: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  price: number;
  prepMinutes: number;
  rating: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rating: number;
  };
  safeForProfile: boolean;
  dietAllowed: boolean;
  allergenSafe: boolean;
  withinBudget: boolean;
  exclusionReasons: string[];
  transparency: {
    recordedAllergens: string[];
    ingredientInfoStatus: "unavailable";
    allergenInfoStatus: "recorded" | "none_recorded" | "unavailable";
    dietCompatible: boolean;
    allergenSafe: boolean;
    matchedAllergens: string[];
    exclusionReasons: string[];
    summary: string;
  };
  detectedIngredientsFromName: string[];
  supportedTasteTags: string[];
  verifiedReviewCount: number;
}

export interface OrderInferenceSummary {
  hasSufficientHistory: boolean;
  deliveredOrdersAnalyzed: number;
  suggestedIngredients: Array<{
    id: string;
    label: string;
    orderCount: number;
    evidence: string;
  }>;
  suggestedTastes: Array<{
    id: string;
    label: string;
    evidence: string;
  }>;
  suggestedCuisines: Array<{ cuisine: string; orderCount: number }>;
  summary: string;
}

export interface DishComparePrepareResponse {
  dishes: DishComparePreparedDish[];
  unavailableDishIds: string[];
  profileGuardrails: {
    authenticated: boolean;
    diet: string | null;
    allergens: string[];
    budget: number | null;
    city: string | null;
  };
  missingCategories: {
    ingredientsMissing: boolean;
    tastesMissing: boolean;
  };
  availableIngredientOptions: Array<{ id: string; label: string }>;
  availableTasteOptions: Array<{
    id: string;
    label: string;
    description: string;
  }>;
  orderInferredSuggestions: OrderInferenceSummary;
}

export interface DishCompareReportDish extends DishComparePreparedDish {
  relativePriceDiff: number;
  matchedConfirmedIngredients: string[];
  matchedInferredIngredients: string[];
  ingredientUnavailableNote: string;
  matchedConfirmedTastes: string[];
  matchedInferredTastes: string[];
  tasteEvidence: string[];
  tasteNote: string;
  compositeScore: number;
}

export interface DishCompareCategoryWinner {
  category: string;
  winnerDishId: string | null;
  winnerDishName: string | null;
  restaurantName: string | null;
  sufficientData: boolean;
  headline: string;
  reason: string;
}

export interface DishCompareReportResponse {
  generatedAt: string;
  dishes: DishCompareReportDish[];
  categoryWinners: DishCompareCategoryWinner[];
  recommendation: {
    dishId: string | null;
    dishName: string | null;
    restaurantId: string | null;
    restaurantName: string | null;
    explanation: string;
    mandatoryGuardrailsApplied: string[];
    confirmedCriteria: string[];
    inferredCriteria: string[];
    skippedCategories: { ingredients: boolean; tastes: boolean };
    unavailableData: string[];
  };
  profileGuardrails: DishComparePrepareResponse["profileGuardrails"];
  orderInferredSuggestions: OrderInferenceSummary;
}

export const intelligenceApi = {
  generateMealPlan: (data: {
    city?: string;
    totalBudget?: number;
    meals?: MealSlot[];
    excludeDishIds?: string[];
  }) =>
    request<MealPlanResponse>("/api/intelligence/meal-plan", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  replaceMeal: (data: {
    city?: string;
    meal: MealSlot;
    maxPrice: number;
    excludeDishIds?: string[];
  }) =>
    request<{
      alternatives: Array<{
        id: string;
        name: string;
        price: number;
        vegType: string;
        jainFriendly: boolean;
        spiceLevel: number;
        rating: number;
        restaurantId: string;
        restaurantName: string;
        cuisine: string;
      }>;
    }>("/api/intelligence/meal-plan/replace", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  discoverByIngredients: (data: {
    ingredients: string[];
    city?: string;
    maxPrice?: number;
  }) =>
    request<{ items: IngredientMatchItem[] }>("/api/intelligence/ingredients", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getMoods: () =>
    request<{
      moods: Array<{ id: string; label: string; description: string }>;
    }>("/api/intelligence/moods", {}, false),

  discoverByMood: (data: { mood: string; city?: string; maxPrice?: number }) =>
    request<{ items: MoodItem[] }>("/api/intelligence/mood", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  compareArena: (data: {
    restaurantIds?: string[];
    city?: string;
    priority?: string;
  }) =>
    request<ArenaComparisonResponse>("/api/intelligence/arena/compare", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  optimizeBudget: (data: { budget?: number; city?: string }) =>
    request<BudgetDiscoverResponse>("/api/intelligence/budget-optimize", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  optimizeCart: (data: { budget?: number }) =>
    request<BudgetCartOptimizeResponse>(
      "/api/intelligence/budget-optimize/cart",
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),

  prepareDishCompare: (dishIds: string[]) =>
    request<DishComparePrepareResponse>(
      "/api/intelligence/dish-compare/prepare",
      {
        method: "POST",
        body: JSON.stringify({ dishIds }),
      },
    ),

  generateDishCompareReport: (data: {
    dishIds: string[];
    selectedIngredients?: string[];
    selectedTastes?: string[];
    acceptedInferredIngredients?: string[];
    acceptedInferredTastes?: string[];
    skippedIngredients?: boolean;
    skippedTastes?: boolean;
    useAiNarrative?: boolean;
  }) =>
    request<DishCompareReportResponse>(
      "/api/intelligence/dish-compare/report",
      {
        method: "POST",
        body: JSON.stringify(data),
      },
    ),
};

export const sproutApi = {
  listConversations: () =>
    request<{ conversations: SproutConversationSummary[] }>(
      "/api/sprout/conversations",
    ),

  createConversation: () =>
    request<{ conversation: SproutConversationSummary }>(
      "/api/sprout/conversations",
      { method: "POST" },
    ),

  getConversation: (id: string) =>
    request<{
      conversation: {
        id: string;
        title: string;
        messages: SproutMessage[];
      };
    }>(`/api/sprout/conversations/${encodeURIComponent(id)}`),

  transcribeAudio: (audioBase64: string, mimeType = "audio/webm") =>
    request<{ text: string }>(
      "/api/sprout/transcribe",
      {
        method: "POST",
        body: JSON.stringify({ audioBase64, mimeType }),
      },
      true,
    ),

  streamChat: async (
    payload: {
      message: string;
      conversationId?: string;
      context?: {
        currentPath?: string;
        currentRestaurantId?: string;
        activeHubTab?: string;
        activeIngredients?: string[];
        selectedMood?: string;
      };
      history?: Array<{ role: "user" | "assistant"; content: string }>;
    },
    onEvent: (event: SproutSseEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> => {
    const headers = new Headers({ "Content-Type": "application/json" });
    const token = getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const res = await fetch(`${API_BASE}/api/sprout/chat`, {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok || !res.body) {
      throw new ApiError(res.status, "CHAT_FAILED", "Could not connect to Sprout");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const lines = block.split("\n");
        const dataLine = lines.find((l) => l.startsWith("data: "));
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine.slice(6)) as SproutSseEvent;
          onEvent(parsed);
        } catch {
          // Ignore malformed SSE chunks
        }
      }
    }
  },
};
