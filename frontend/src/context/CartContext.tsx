import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cartApi } from "../lib/api";
import type { CartView } from "../types/cart";
import { useAuth } from "./useAuth";
import { CartContext, type CartContextValue } from "./useCart";

function applyOptimisticDishQty(
  prev: CartView | null,
  dishId: string,
  nextQty: number,
): CartView | null {
  if (!prev) return prev;
  const existing = prev.items.find((i) => i.dishId === dishId);
  if (!existing) return prev;

  const updatedItems =
    nextQty <= 0
      ? prev.items.filter((i) => i.dishId !== dishId)
      : prev.items.map((i) =>
          i.dishId === dishId
            ? {
                ...i,
                quantity: nextQty,
                lineTotal: i.unitPrice * nextQty,
              }
            : i,
        );

  const subtotal = updatedItems.reduce((sum, i) => sum + i.lineTotal, 0);
  const itemCount = updatedItems.reduce((sum, i) => sum + i.quantity, 0);
  const deliveryFee =
    subtotal <= 0 ? 0 : subtotal >= prev.freeDeliveryThreshold ? 0 : 35;
  const totalAmount = subtotal + deliveryFee;

  return {
    ...prev,
    restaurant: updatedItems.length === 0 ? null : prev.restaurant,
    items: updatedItems,
    itemCount,
    subtotal,
    deliveryFee,
    totalAmount,
    withinBudget: totalAmount <= prev.userBudget,
  };
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, token } = useAuth();
  const [cart, setCart] = useState<CartView | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const cartRef = useRef<CartView | null>(null);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);
  const mutationSeqRef = useRef(0);
  const dishQueuesRef = useRef<Map<string, Promise<void>>>(new Map());

  const enqueueDishMutation = useCallback(
    (dishId: string, task: () => Promise<void>): Promise<void> => {
      const previous = dishQueuesRef.current.get(dishId) ?? Promise.resolve();
      const next = previous
        .catch(() => {})
        .then(task)
        .finally(() => {
          if (dishQueuesRef.current.get(dishId) === next) {
            dishQueuesRef.current.delete(dishId);
          }
        });
      dishQueuesRef.current.set(dishId, next);
      return next;
    },
    [],
  );

  const refreshCart = useCallback(async () => {
    if (!token) {
      setCart(null);
      return;
    }
    const startSeq = mutationSeqRef.current;
    const res = await cartApi.get();
    if (mutationSeqRef.current === startSeq) {
      setCart(res.cart);
    }
  }, [token]);

  useEffect(() => {
    if (!user || !token) {
      return;
    }
    let cancelled = false;
    const startSeq = mutationSeqRef.current;
    cartApi
      .get()
      .then((res) => {
        if (!cancelled && mutationSeqRef.current === startSeq) {
          setCart(res.cart);
        }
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
      await enqueueDishMutation(dishId, async () => {
        const mySeq = ++mutationSeqRef.current;
        const snapshot = cartRef.current;
        const existing = snapshot?.items.find((i) => i.dishId === dishId);
        if (existing && !replaceCart) {
          setCart(
            applyOptimisticDishQty(snapshot, dishId, existing.quantity + quantity),
          );
        }
        try {
          const res = await cartApi.addItem({ dishId, quantity, replaceCart });
          if (mutationSeqRef.current === mySeq) {
            setCart(res.cart);
          }
        } catch (err) {
          if (mutationSeqRef.current === mySeq) {
            setCart(snapshot);
          }
          throw err;
        }
      });
    },
    [enqueueDishMutation],
  );

  const updateQuantity = useCallback(
    async (dishId: string, quantity: number) => {
      await enqueueDishMutation(dishId, async () => {
        const mySeq = ++mutationSeqRef.current;
        const snapshot = cartRef.current;
        setCart(applyOptimisticDishQty(snapshot, dishId, quantity));
        try {
          const res = await cartApi.updateItem(dishId, quantity);
          if (mutationSeqRef.current === mySeq) {
            setCart(res.cart);
          }
        } catch (err) {
          if (mutationSeqRef.current === mySeq) {
            setCart(snapshot);
          }
          throw err;
        }
      });
    },
    [enqueueDishMutation],
  );

  const removeItem = useCallback(
    async (dishId: string) => {
      await enqueueDishMutation(dishId, async () => {
        const mySeq = ++mutationSeqRef.current;
        const snapshot = cartRef.current;
        setCart(applyOptimisticDishQty(snapshot, dishId, 0));
        try {
          const res = await cartApi.removeItem(dishId);
          if (mutationSeqRef.current === mySeq) {
            setCart(res.cart);
          }
        } catch (err) {
          if (mutationSeqRef.current === mySeq) {
            setCart(snapshot);
          }
          throw err;
        }
      });
    },
    [enqueueDishMutation],
  );

  const clearCart = useCallback(async () => {
    const mySeq = ++mutationSeqRef.current;
    const res = await cartApi.clear();
    if (mutationSeqRef.current === mySeq) {
      setCart(res.cart);
    }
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
