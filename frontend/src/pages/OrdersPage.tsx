import {
  CheckCircle2,
  Clock,
  Loader2,
  Package,
  RefreshCw,
  ShoppingBag,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { ApiError, orderApi } from "../lib/api";
import type { Order, OrderStatus } from "../types/cart";

const LIFECYCLE_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Preparing" },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { status: "DELIVERED", label: "Delivered" },
];

function StatusTracker({ status }: { status: OrderStatus }) {
  if (status === "CANCELLED") {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
        <XCircle className="h-3.5 w-3.5" />
        Order Cancelled
      </div>
    );
  }

  const currentIdx = LIFECYCLE_STEPS.findIndex((s) => s.status === status);

  return (
    <div className="mt-4">
      <div className="grid grid-cols-5 gap-1.5">
        {LIFECYCLE_STEPS.map((step, idx) => {
          const completed = idx <= currentIdx;
          const active = idx === currentIdx;
          return (
            <div key={step.status} className="space-y-1.5">
              <div
                className={`h-2 rounded-full transition ${
                  completed
                    ? active
                      ? "bg-sprout-500"
                      : "bg-sprout-600"
                    : "bg-slate-200"
                }`}
              />
              <p
                className={`text-[10px] font-semibold leading-tight sm:text-xs ${
                  completed ? "text-ink-950" : "text-ink-400"
                }`}
              >
                {step.label}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function OrdersPage() {
  const [searchParams] = useSearchParams();
  const justPlacedId = searchParams.get("placed");

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const res = await orderApi.list();
      setOrders(res.orders);
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not load orders.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    orderApi
      .list()
      .then((res) => {
        if (!cancelled) setOrders(res.orders);
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            variant: "error",
            message:
              err instanceof ApiError ? err.message : "Could not load orders.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Poll active orders every 4s to reflect real backend lifecycle simulator progress
  const hasActiveOrder = orders.some(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED",
  );

  useEffect(() => {
    if (!hasActiveOrder) return;
    const interval = window.setInterval(() => {
      void loadOrders();
    }, 4000);
    return () => window.clearInterval(interval);
  }, [hasActiveOrder, loadOrders]);

  async function handleCancelOrder(orderId: string) {
    setCancellingId(orderId);
    setFeedback(null);
    try {
      await orderApi.cancel(orderId, "Cancelled by customer");
      await loadOrders();
      setFeedback({
        variant: "success",
        message: "Order has been cancelled.",
      });
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not cancel order.",
      });
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink-950">
            Your Orders
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Track live kitchen preparation and delivery status.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadOrders()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {justPlacedId && (
        <div className="mt-5 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-bold">Order placed successfully!</p>
            <p className="text-xs text-emerald-800">
              Order ID: <code className="font-mono">{justPlacedId}</code> — live
              status updates automatically below.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div className="mt-5">
          <Alert
            variant={feedback.variant}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        </div>
      )}

      {loading ? (
        <div className="mt-8 flex items-center justify-center py-16 text-ink-500">
          <Loader2 className="h-6 w-6 animate-spin text-sprout-600" />
        </div>
      ) : orders.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-surface-border bg-white p-12 text-center">
          <ShoppingBag className="mx-auto h-9 w-9 text-ink-400" />
          <h2 className="mt-3 font-display text-lg font-bold text-ink-950">
            No orders yet
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            Browse restaurants, add safe dishes to your cart, and place your
            first order.
          </p>
          <Link
            to="/restaurants"
            className="mt-5 inline-flex rounded-xl bg-sprout-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sprout-700"
          >
            Discover restaurants
          </Link>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {orders.map((order) => {
            const canCancel =
              order.status === "PLACED" || order.status === "ACCEPTED";
            return (
              <article
                key={order.id}
                className="rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex items-center gap-2">
                      <Package className="h-4 w-4 text-sprout-600" />
                      <h2 className="font-display text-lg font-bold text-ink-950">
                        {order.restaurantName}
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-500">
                      Placed {new Date(order.placedAt).toLocaleString()} ·{" "}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        ETA {order.etaMinutes} min
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-display text-lg font-extrabold text-ink-950">
                      ₹{order.totalAmount}
                    </span>
                    {canCancel && (
                      <button
                        type="button"
                        disabled={cancellingId === order.id}
                        onClick={() => handleCancelOrder(order.id)}
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                      >
                        {cancellingId === order.id ? "Cancelling..." : "Cancel"}
                      </button>
                    )}
                  </div>
                </div>

                <StatusTracker status={order.status} />

                <div className="mt-4 space-y-1.5 border-t border-surface-border pt-3 text-xs text-ink-700">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex justify-between">
                      <span>
                        {item.quantity} × {item.dishName}
                      </span>
                      <span className="font-medium">₹{item.lineTotal}</span>
                    </div>
                  ))}
                  {order.deliveryAddress && (
                    <p className="pt-1 text-[11px] text-ink-400">
                      Delivery: {order.deliveryAddress}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
