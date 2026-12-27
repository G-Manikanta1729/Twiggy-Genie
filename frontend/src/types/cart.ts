import type { EtaEstimate } from "./restaurant";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface CartItemView {
  dishId: string;
  dishName: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
  safety: {
    safe: boolean;
    reasons: string[];
  };
}

export interface CartView {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  } | null;
  items: CartItemView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  freeDeliveryThreshold: number;
  eta: EtaEstimate | null;
  withinBudget: boolean;
  userBudget: number;
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  requiresHighValueApproval: boolean;
  restaurant: {
    id: string;
    name: string;
    city: string;
  };
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  eta: EtaEstimate;
  deliveryAddress: string | null;
}

export interface OrderItem {
  id: string;
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface GroupOrderInfo {
  shareCode: string;
  role: "organizer" | "participant";
  participants: Array<{
    displayName: string;
    isOrganizer: boolean;
  }>;
  myItems: Array<{
    id: string;
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  mySubtotal: number;
}

export interface Order {
  id: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string | null;
  confirmationId: string;
  placedAt: string;
  acceptedAt: string | null;
  preparingAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  items: OrderItem[];
  groupInfo?: GroupOrderInfo | null;
}
