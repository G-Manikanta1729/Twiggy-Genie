import {
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  FastForward,
  Loader2,
  Package,
  PackageCheck,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Star,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { useCart } from "../context/useCart";
import { ApiError, favoritesApi, orderApi, reviewsApi } from "../lib/api";
import type { Order, OrderStatus } from "../types/cart";

const LIFECYCLE_STEPS: Array<{
  status: OrderStatus;
  label: string;
  Icon: typeof ReceiptText;
}> = [
  { status: "PLACED", label: "Placed", Icon: ReceiptText },
  { status: "ACCEPTED", label: "Accepted", Icon: CheckCircle2 },
  { status: "PREPARING", label: "Preparing", Icon: ChefHat },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery", Icon: Bike },
  { status: "DELIVERED", label: "Delivered", Icon: PackageCheck },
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
      <div className="grid grid-cols-5 items-start gap-1">
        {LIFECYCLE_STEPS.map((step, idx) => {
          const isCompleted =
            idx < currentIdx || (idx === currentIdx && status === "DELIVERED");
          const isActive = idx === currentIdx && status !== "DELIVERED";
          const isDoneOrActive = idx <= currentIdx;
          const StepIcon = step.Icon;

          return (
            <div key={step.status} className="relative flex flex-col items-center text-center">
              {idx < LIFECYCLE_STEPS.length - 1 && (
                <div className="absolute left-1/2 top-4 h-1 w-full -translate-y-1/2 bg-slate-200">
                  <div
                    className={`h-full transition-all duration-500 ${
                      idx < currentIdx
                        ? "w-full bg-sprout-600"
                        : isActive
                          ? "w-1/2 animate-order-progress bg-sprout-400"
                          : "w-0 bg-transparent"
                    }`}
                  />
                </div>
              )}

              <div
                className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full transition-all duration-300 ${
                  isCompleted
                    ? "bg-sprout-600 text-white shadow-sm"
                    : isActive
                      ? "bg-sprout-500 text-white ring-4 ring-sprout-100 animate-order-stage-active"
                      : "bg-slate-100 text-ink-400 ring-1 ring-slate-200"
                }`}
              >
                {isCompleted && status !== "DELIVERED" ? (
                  <Check className="h-4 w-4 stroke-[2.5]" />
                ) : (
                  <StepIcon
                    className={`h-4 w-4 ${
                      isActive && step.status === "OUT_FOR_DELIVERY"
                        ? "animate-rider-ride"
                        : ""
                    }`}
                  />
                )}
              </div>

              <p
                className={`mt-1.5 text-[10px] font-semibold leading-tight sm:text-xs ${
                  isDoneOrActive ? "text-ink-950" : "text-ink-400"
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
  const { refreshCart, openDrawer } = useCart();
  const [searchParams] = useSearchParams();
  const justPlacedId = searchParams.get("placed");

  const [orders, setOrders] = useState<Order[]>([]);
  const [fastForwardEnabled, setFastForwardEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  const loadOrders = useCallback(async (showFeedback = false) => {
    try {
      const res = await orderApi.list();
      setOrders(res.orders);
      setFastForwardEnabled(Boolean(res.fastForwardEnabled));
      if (showFeedback) {
        setFeedback({
          variant: "success",
          message: "Orders refreshed with latest status.",
        });
      }
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : "Could not load orders.",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  function handleManualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setFeedback(null);
    void loadOrders(true);
  }

  useEffect(() => {
    let cancelled = false;
    orderApi
      .list()
      .then((res) => {
        if (!cancelled) {
          setOrders(res.orders);
          setFastForwardEnabled(Boolean(res.fastForwardEnabled));
        }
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

  async function handleFastForwardOrder(orderId: string) {
    if (advancingId) return;
    setAdvancingId(orderId);
    setFeedback(null);
    try {
      const res = await orderApi.advance(orderId);
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, ...res.order } : o)),
      );
      setFeedback({
        variant: "success",
        message: `[Test Simulation] Order advanced to ${res.order.status.replaceAll("_", " ")}.`,
      });
    } catch (err) {
      setFeedback({
        variant: "error",
        message:
          err instanceof ApiError
            ? err.message
            : "Could not advance order status.",
      });
    } finally {
      setAdvancingId(null);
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
          disabled={refreshing || loading}
          onClick={handleManualRefresh}
          className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition hover:bg-surface-canvas disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-sprout-600" : ""}`}
          />
          {refreshing ? "Refreshing..." : "Refresh"}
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
            const groupInfo = order.groupInfo ?? null;
            const isGroupParticipant =
              groupInfo !== null && groupInfo.role === "participant";
            const canCancel =
              !isGroupParticipant &&
              (order.status === "PLACED" || order.status === "ACCEPTED");
            const canFastForward =
              !isGroupParticipant &&
              fastForwardEnabled &&
              order.status !== "DELIVERED" &&
              order.status !== "CANCELLED";
            return (
              <article
                key={order.id}
                className="rounded-3xl border border-surface-border bg-white p-5 shadow-card sm:p-6"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Package className="h-4 w-4 text-sprout-600" />
                      <h2 className="font-display text-lg font-bold text-ink-950">
                        {order.restaurantName}
                      </h2>
                      {groupInfo && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            groupInfo.role === "organizer"
                              ? "bg-sprout-100 text-sprout-800"
                              : "bg-sky-dome-50 text-sky-dome-700 ring-1 ring-sky-dome-200"
                          }`}
                        >
                          {groupInfo.role === "organizer"
                            ? "Group Order · Created by You"
                            : "Group Order · Joined by You"}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-ink-500">
                      Order{" "}
                      <code className="font-mono text-[11px] text-ink-700">
                        {order.id}
                      </code>{" "}
                      · Placed {new Date(order.placedAt).toLocaleString()} ·{" "}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        ETA {order.etaMinutes} min
                      </span>
                    </p>
                    {groupInfo && (
                      <p className="mt-1 text-[11px] text-ink-500">
                        Participants:{" "}
                        {groupInfo.participants
                          .map((p) =>
                            p.isOrganizer
                              ? `${p.displayName} (Organizer)`
                              : p.displayName,
                          )
                          .join(", ")}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-extrabold text-ink-950">
                      ₹{order.totalAmount}
                    </span>
                    <button
                      type="button"
                      disabled={reorderingId === order.id}
                      onClick={async () => {
                        setReorderingId(order.id);
                        setFeedback(null);
                        try {
                          const res = await favoritesApi.executeReorder(order.id);
                          await refreshCart();
                          openDrawer();
                          if (res.excludedItems.length > 0) {
                            setFeedback({
                              variant: "success",
                              message: `Reordered ${res.reorderedCount} item(s). Excluded: ${res.excludedItems.map((e) => `${e.dishName} (${e.reason})`).join(", ")}.`,
                            });
                          }
                        } catch (err) {
                          if (
                            err instanceof ApiError &&
                            err.code === "CART_CONFLICT"
                          ) {
                            const replace = window.confirm(
                              "Your cart has items from another restaurant. Replace cart with this reorder?",
                            );
                            if (replace) {
                              await favoritesApi.executeReorder(order.id, true);
                              await refreshCart();
                              openDrawer();
                            }
                          } else {
                            setFeedback({
                              variant: "error",
                              message:
                                err instanceof ApiError
                                  ? err.message
                                  : "Could not reorder this order.",
                            });
                          }
                        } finally {
                          setReorderingId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-sprout-300 bg-sprout-50 px-3 py-1.5 text-xs font-semibold text-sprout-800 hover:bg-sprout-100 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {reorderingId === order.id ? "Reordering..." : "Reorder"}
                    </button>
                    {order.status === "DELIVERED" && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewOrderId((prev) =>
                            prev === order.id ? null : order.id,
                          );
                          setReviewRating(5);
                          setReviewComment("");
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <Star className="h-3.5 w-3.5" />
                        Review
                      </button>
                    )}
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
                    {canFastForward && (
                      <button
                        type="button"
                        disabled={advancingId === order.id}
                        onClick={() => void handleFastForwardOrder(order.id)}
                        title="Testing/simulation only (not a real delivery action): advance order by one stage"
                        aria-label={`Fast forward order ${order.id} (testing simulation only, not a real delivery action)`}
                        className="inline-flex items-center gap-1 rounded-xl border border-dashed border-sky-dome-300 bg-sky-dome-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-dome-700 transition hover:bg-sky-dome-100 disabled:opacity-50"
                      >
                        <FastForward className="h-3 w-3" />
                        {advancingId === order.id ? "Advancing..." : "Fast Forward"}
                        <span className="rounded bg-white/80 px-1 text-[9px] font-bold uppercase tracking-wide text-sky-dome-600 ring-1 ring-sky-dome-200">
                          Test
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <StatusTracker status={order.status} />

                <div className="mt-4 space-y-1.5 border-t border-surface-border pt-3 text-xs text-ink-700">
                  {isGroupParticipant && groupInfo ? (
                    <>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                        Your Contributed Items
                      </p>
                      {groupInfo.myItems.length === 0 ? (
                        <p className="text-ink-400">
                          You did not add items to this group order.
                        </p>
                      ) : (
                        groupInfo.myItems.map((item) => (
                          <div key={item.id} className="flex justify-between">
                            <span>
                              {item.quantity} × {item.dishName}
                            </span>
                            <span className="font-medium">
                              ₹{item.lineTotal}
                            </span>
                          </div>
                        ))
                      )}
                      <div className="flex justify-between border-t border-dashed border-surface-border pt-1.5 font-semibold text-ink-900">
                        <span>Your Contribution</span>
                        <span>₹{groupInfo.mySubtotal}</span>
                      </div>
                      <div className="flex justify-between text-[11px] text-ink-500">
                        <span>
                          Total Group Order (incl. ₹{order.deliveryFee} delivery)
                        </span>
                        <span>₹{order.totalAmount}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      {order.items.map((item) => (
                        <div key={item.id} className="flex justify-between">
                          <span>
                            {item.quantity} × {item.dishName}
                          </span>
                          <span className="font-medium">₹{item.lineTotal}</span>
                        </div>
                      ))}
                      {groupInfo && (
                        <div className="flex justify-between text-[11px] text-ink-500">
                          <span>Delivery Fee</span>
                          <span>₹{order.deliveryFee}</span>
                        </div>
                      )}
                    </>
                  )}
                  {order.deliveryAddress && (
                    <p className="pt-1 text-[11px] text-ink-400">
                      Delivery: {order.deliveryAddress}
                    </p>
                  )}
                </div>

                {reviewOrderId === order.id && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSubmittingReview(true);
                      setFeedback(null);
                      try {
                        await reviewsApi.submitRestaurantReview({
                          orderId: order.id,
                          rating: reviewRating,
                          comment: reviewComment.trim(),
                        });
                        setReviewOrderId(null);
                        setFeedback({
                          variant: "success",
                          message: "Verified review submitted! Thank you.",
                        });
                      } catch (err) {
                        setFeedback({
                          variant: "error",
                          message:
                            err instanceof ApiError
                              ? err.message
                              : "Could not submit review.",
                        });
                      } finally {
                        setSubmittingReview(false);
                      }
                    }}
                    className="mt-4 space-y-2.5 rounded-2xl border border-surface-border bg-surface-canvas p-4 text-xs"
                  >
                    <p className="font-bold text-ink-950">
                      Review {order.restaurantName} (Verified Purchase)
                    </p>
                    <div className="flex items-center gap-2">
                      <label htmlFor={`rating-${order.id}`} className="font-semibold">
                        Rating:
                      </label>
                      <select
                        id={`rating-${order.id}`}
                        value={reviewRating}
                        onChange={(e) => setReviewRating(Number(e.target.value))}
                        className="rounded-lg border border-surface-border bg-white px-2.5 py-1"
                      >
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n} Star{n === 1 ? "" : "s"}
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      required
                      minLength={3}
                      maxLength={600}
                      rows={2}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share your verified dining feedback..."
                      className="w-full rounded-xl border border-surface-border bg-white p-2.5 outline-none focus:border-sprout-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReviewOrderId(null)}
                        className="rounded-lg border border-surface-border bg-white px-3 py-1.5 font-semibold text-ink-600"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={submittingReview}
                        className="rounded-lg bg-sprout-600 px-3.5 py-1.5 font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
                      >
                        {submittingReview ? "Submitting..." : "Submit Review"}
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
