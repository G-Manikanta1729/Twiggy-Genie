import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { ApiError, authApi, orderApi } from "../lib/api";
import type { OrderPreview } from "../types/cart";
import { Alert } from "./Alert";

export function CartDrawer() {
  const {
    cart,
    isDrawerOpen,
    closeDrawer,
    updateQuantity,
    removeItem,
    clearCart,
    refreshCart,
  } = useCart();
  const { user, addresses, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [showNewAddr, setShowNewAddr] = useState(false);
  const [newAddrLabel, setNewAddrLabel] = useState("Home");
  const [newAddrLine1, setNewAddrLine1] = useState("");
  const [newAddrCity, setNewAddrCity] = useState(user?.city ?? "Bengaluru");
  const [savingAddr, setSavingAddr] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeAddressId =
    selectedAddressId ||
    addresses.find((a) => a.isDefault)?.id ||
    addresses[0]?.id ||
    "";

  if (!isDrawerOpen) return null;

  async function handleQuantity(dishId: string, nextQty: number) {
    setBusyDishId(dishId);
    setError(null);
    setPreview(null);
    try {
      await updateQuantity(dishId, nextQty);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update cart.");
    } finally {
      setBusyDishId(null);
    }
  }

  async function handleRemove(dishId: string) {
    setBusyDishId(dishId);
    setError(null);
    setPreview(null);
    try {
      await removeItem(dishId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove item.");
    } finally {
      setBusyDishId(null);
    }
  }

  async function handlePreviewOrder(overrideAddressId?: string) {
    setPreviewing(true);
    setError(null);
    setHighValueChecked(false);
    const addrId = overrideAddressId ?? (activeAddressId || undefined);
    try {
      const res = await orderApi.preview(addrId);
      setPreview(res.preview);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not preview order. Please check your cart and budget.",
      );
    } finally {
      setPreviewing(false);
    }
  }

  async function handleConfirmOrder() {
    if (!preview) return;
    setPlacing(true);
    setError(null);
    try {
      const res = await orderApi.place({
        confirmationId: preview.confirmationId,
        addressId: activeAddressId || undefined,
        confirmHighValue: preview.requiresHighValueApproval
          ? highValueChecked
          : false,
      });
      setPreview(null);
      await refreshCart();
      closeDrawer();
      navigate(`/orders?placed=${encodeURIComponent(res.order.id)}`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not place order. Please preview again.",
      );
    } finally {
      setPlacing(false);
    }
  }

  const hasItems = Boolean(cart && cart.items.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink-950/35 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Your Cart"
    >
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-elevated">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-surface-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-sprout-600" />
            <div>
              <h2 className="font-display text-base font-bold text-ink-950">
                {preview ? "Order Preview & Confirmation" : "Your Cart"}
              </h2>
              {cart?.restaurant && (
                <p className="text-xs text-ink-500">
                  {cart.restaurant.name} · {cart.restaurant.city}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setPreview(null);
              closeDrawer();
            }}
            aria-label="Close cart"
            className="rounded-xl p-1.5 text-ink-500 hover:bg-surface-canvas hover:text-ink-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <Alert
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          )}

          {!hasItems ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-canvas text-ink-400">
                <ShoppingBag className="h-7 w-7" />
              </div>
              <p className="mt-4 font-display text-base font-bold text-ink-950">
                Your cart is empty
              </p>
              <p className="mt-1 max-w-xs text-xs text-ink-500">
                Explore partner restaurants and add dishes that match your
                dietary profile.
              </p>
              <Link
                to="/restaurants"
                onClick={closeDrawer}
                className="mt-5 rounded-xl bg-sprout-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sprout-700"
              >
                Browse restaurants
              </Link>
            </div>
          ) : preview ? (
            /* Explicit Order Preview & Confirmation Step */
            <div className="space-y-4">
              <div className="rounded-2xl border border-sprout-200 bg-sprout-50/50 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-sprout-800">
                  <ShieldCheck className="h-4 w-4 text-sprout-600" />
                  <span>Verified Snapshot · Confirmation Ready</span>
                </div>
                <p className="mt-1 text-[11px] text-ink-500">
                  Confirmation ID:{" "}
                  <code className="font-mono text-[10px]">
                    {preview.confirmationId.slice(0, 14)}…
                  </code>
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-surface-border p-4">
                <p className="text-xs font-bold text-ink-950">
                  {preview.restaurant.name}
                </p>
                {preview.items.map((item) => (
                  <div
                    key={item.dishId}
                    className="flex items-center justify-between text-xs text-ink-700"
                  >
                    <span>
                      {item.quantity} × {item.dishName}
                    </span>
                    <span className="font-semibold text-ink-950">
                      ₹{item.lineTotal}
                    </span>
                  </div>
                ))}
                <div className="space-y-1 border-t border-surface-border pt-2.5 text-xs">
                  <div className="flex justify-between text-ink-500">
                    <span>Subtotal</span>
                    <span>₹{preview.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-ink-500">
                    <span>Delivery fee</span>
                    <span>
                      {preview.deliveryFee === 0
                        ? "FREE"
                        : `₹${preview.deliveryFee}`}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1 text-sm font-extrabold text-ink-950">
                    <span>Total to pay</span>
                    <span>₹{preview.totalAmount}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5 text-xs text-ink-700">
                <div className="flex items-center gap-2 font-semibold text-ink-900">
                  <Clock className="h-3.5 w-3.5 text-sprout-600" />
                  <span>Estimated delivery: {preview.eta.etaMinutes} min</span>
                </div>
                <p className="mt-0.5 text-[11px] text-ink-500">
                  {preview.eta.prepMinutes}m prep + {preview.eta.travelMinutes}m
                  travel ·{" "}
                  {preview.eta.etaSource === "haversine_gps" &&
                  preview.eta.distanceKm !== null
                    ? `${preview.eta.distanceKm} km from saved address`
                    : "City-level estimate (no GPS coordinates)"}
                </p>
                {preview.deliveryAddress && (
                  <p className="mt-1 text-[11px] text-ink-500">
                    Delivering to: {preview.deliveryAddress}
                  </p>
                )}
              </div>

              {preview.requiresHighValueApproval && (
                <label className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                  <input
                    type="checkbox"
                    checked={highValueChecked}
                    onChange={(e) => setHighValueChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-sprout-600"
                  />
                  <span>
                    <strong>High-value order confirmation:</strong> This order
                    exceeds ₹2,000. Check to explicitly approve placing ₹
                    {preview.totalAmount}.
                  </span>
                </label>
              )}

              {/* Checkout Delivery Address Selector */}
              <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink-950">
                    Delivery Address
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNewAddr((v) => !v)}
                    className="font-semibold text-sprout-700 hover:underline"
                  >
                    {showNewAddr ? "Cancel" : "+ Add Address"}
                  </button>
                </div>

                {addresses.length > 0 ? (
                  <select
                    value={activeAddressId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedAddressId(nextId);
                      void handlePreviewOrder(nextId);
                    }}
                    aria-label="Select delivery address"
                    className="mt-2 w-full rounded-xl border border-surface-border bg-white px-3 py-2 text-xs font-medium text-ink-900"
                  >
                    {addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}: {a.line1} ({a.city})
                        {a.isDefault ? " · Default" : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-1 text-ink-500">
                    No saved address yet. Add one below or manage in Profile.
                  </p>
                )}

                {showNewAddr && (
                  <div className="mt-2.5 space-y-2 border-t border-surface-border pt-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={newAddrLabel}
                        onChange={(e) => setNewAddrLabel(e.target.value)}
                        aria-label="Address label"
                        className="rounded-lg border border-surface-border bg-white px-2 py-1.5"
                      >
                        <option value="Home">Home</option>
                        <option value="Work">Work</option>
                        <option value="Other">Other</option>
                      </select>
                      <input
                        type="text"
                        value={newAddrCity}
                        onChange={(e) => setNewAddrCity(e.target.value)}
                        placeholder="City"
                        className="col-span-2 rounded-lg border border-surface-border bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <input
                      type="text"
                      value={newAddrLine1}
                      onChange={(e) => setNewAddrLine1(e.target.value)}
                      placeholder="Street / Flat / Building"
                      className="w-full rounded-lg border border-surface-border bg-white px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      disabled={savingAddr || !newAddrLine1.trim()}
                      onClick={async () => {
                        setSavingAddr(true);
                        setError(null);
                        try {
                          const created = await authApi.createAddress({
                            label: newAddrLabel,
                            line1: newAddrLine1.trim(),
                            city: newAddrCity.trim() || "Bengaluru",
                            isDefault: addresses.length === 0,
                          });
                          await refreshProfile();
                          setSelectedAddressId(created.address.id);
                          setNewAddrLine1("");
                          setShowNewAddr(false);
                        } catch (err) {
                          setError(
                            err instanceof ApiError
                              ? err.message
                              : "Could not save address.",
                          );
                        } finally {
                          setSavingAddr(false);
                        }
                      }}
                      className="w-full rounded-lg bg-sprout-600 px-3 py-1.5 font-semibold text-white hover:bg-sprout-700 disabled:opacity-50"
                    >
                      {savingAddr ? "Saving..." : "Save & Use Address"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Live Cart Items */
            <div className="space-y-3">
              {!cart?.withinBudget && (
                <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Cart total (₹{cart?.totalAmount}) exceeds your profile budget
                    (₹{cart?.userBudget}). Remove an item or update your budget
                    in Profile.
                  </span>
                </div>
              )}

              {cart?.items.map((item) => {
                const isBusy = busyDishId === item.dishId;
                return (
                  <div
                    key={item.dishId}
                    className="flex items-start justify-between gap-3 rounded-2xl border border-surface-border bg-surface-canvas/50 p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink-950">
                        {item.dishName}
                      </p>
                      <p className="text-xs text-ink-500">
                        ₹{item.unitPrice} each
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center rounded-xl border border-surface-border bg-white">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleQuantity(item.dishId, item.quantity - 1)
                          }
                          aria-label={`Decrease ${item.dishName} quantity`}
                          className="p-1.5 text-ink-700 hover:text-sprout-700 disabled:opacity-50"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[24px] text-center text-xs font-bold text-ink-950">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleQuantity(item.dishId, item.quantity + 1)
                          }
                          aria-label={`Increase ${item.dishName} quantity`}
                          className="p-1.5 text-ink-700 hover:text-sprout-700 disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <span className="min-w-[52px] text-right text-sm font-bold text-ink-950">
                        ₹{item.lineTotal}
                      </span>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRemove(item.dishId)}
                        aria-label={`Remove ${item.dishName}`}
                        className="rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {cart && cart.subtotal < cart.freeDeliveryThreshold && (
                <p className="rounded-xl bg-sky-dome-50 px-3 py-2 text-[11px] font-medium text-sky-dome-600">
                  Add ₹{cart.freeDeliveryThreshold - cart.subtotal} more for
                  free delivery!
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {hasItems && cart && (
          <div className="border-t border-surface-border bg-white p-5">
            {preview ? (
              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={placing}
                  onClick={() => setPreview(null)}
                  className="flex-1 rounded-xl border border-surface-border px-4 py-3 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
                >
                  Back to cart
                </button>
                <button
                  type="button"
                  disabled={
                    placing ||
                    (preview.requiresHighValueApproval && !highValueChecked)
                  }
                  onClick={handleConfirmOrder}
                  className="inline-flex flex-[1.5] items-center justify-center gap-2 rounded-xl bg-sprout-600 px-4 py-3 text-xs font-semibold text-white shadow-sm hover:bg-sprout-700 disabled:opacity-60"
                >
                  {placing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Placing order...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Confirm &amp; Place ₹{preview.totalAmount}
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-ink-500">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-ink-500">
                    <span>Delivery fee</span>
                    <span>
                      {cart.deliveryFee === 0 ? "FREE" : `₹${cart.deliveryFee}`}
                    </span>
                  </div>
                  {cart.eta && (
                    <div className="flex justify-between gap-2 text-ink-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-sprout-600" />
                        ETA ({cart.eta.prepMinutes}m prep +{" "}
                        {cart.eta.travelMinutes}m travel)
                      </span>
                      <span className="font-semibold text-ink-700">
                        {cart.eta.etaMinutes} min
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-extrabold text-ink-950">
                    <span>Total</span>
                    <span>₹{cart.totalAmount}</span>
                  </div>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => void clearCart()}
                    className="rounded-xl border border-surface-border px-3.5 py-3 text-xs font-semibold text-ink-700 hover:bg-rose-50 hover:text-rose-700"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={previewing || !cart.withinBudget}
                    onClick={() => void handlePreviewOrder()}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-sprout-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-sprout-700 disabled:opacity-60"
                  >
                    {previewing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      "Preview Order"
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
