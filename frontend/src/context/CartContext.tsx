import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { cartApi } from "../lib/api";
import type { CartView } from "../types/cart";
import { useAuth } from "./useAuth";
import { CartContext, type CartContextValue } from "./useCart";

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, token } = useAuth();
  const [cart, setCart] = useState<CartView | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const refreshCart = useCallback(async () => {
    if (!token) {
      setCart(null);
      return;
    }
    const res = await cartApi.get();
    setCart(res.cart);
  }, [token]);

  useEffect(() => {
    if (!user || !token) {
      return;
    }
    let cancelled = false;
    cartApi
      .get()
      .then((res) => {
        if (!cancelled) setCart(res.cart);
      })
      .catch(() => {
        if (!cancelled) setCart(null);
      });
    return () => {
      cancelled = true;
    };
  }, [user, token]);

  const activeCart = user && token ? cart : null;

  const addItem = useCallback(
    async (dishId: string, quantity = 1, replaceCart = false) => {
      const res = await cartApi.addItem({ dishId, quantity, replaceCart });
      setCart(res.cart);
    },
    [],
  );

  const updateQuantity = useCallback(async (dishId: string, quantity: number) => {
    const res = await cartApi.updateItem(dishId, quantity);
    setCart(res.cart);
  }, []);

  const removeItem = useCallback(async (dishId: string) => {
    const res = await cartApi.removeItem(dishId);
    setCart(res.cart);
  }, []);

  const clearCart = useCallback(async () => {
    const res = await cartApi.clear();
    setCart(res.cart);
  }, []);

  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);

  const value = useMemo<CartContextValue>(
    () => ({
      cart: activeCart,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
      refreshCart,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    }),
    [
      activeCart,
      isDrawerOpen,
      openDrawer,
      closeDrawer,
      refreshCart,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
