import { createContext, useContext } from "react";
import type { CartView } from "../types/cart";

export interface CartContextValue {
  cart: CartView | null;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  refreshCart: () => Promise<void>;
  addItem: (
    dishId: string,
    quantity?: number,
    replaceCart?: boolean,
  ) => Promise<void>;
  updateQuantity: (dishId: string, quantity: number) => Promise<void>;
  removeItem: (dishId: string) => Promise<void>;
  clearCart: () => Promise<void>;
}

export const CartContext = createContext<CartContextValue | null>(null);

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart must be used inside a CartProvider");
  }
  return ctx;
}
