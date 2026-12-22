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

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";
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
  preview: () =>
    request<{ preview: OrderPreview }>("/api/orders/preview", {
      method: "POST",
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

  list: () => request<{ orders: Order[] }>("/api/orders"),

  get: (id: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}`),

  cancel: (id: string, reason?: string) =>
    request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
