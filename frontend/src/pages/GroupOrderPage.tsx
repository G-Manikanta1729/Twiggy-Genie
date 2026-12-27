import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Lock,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { CompareDishButton } from "../components/CompareDishButton";
import { GuidedGroupPoll } from "../components/GuidedGroupPoll";
import { SmartImage } from "../components/SmartImage";
import { useAuth } from "../context/useAuth";
import { resolveDishImage } from "../utils/imageResolver";
import {
  ApiError,
  groupCompatibilityApi,
  groupOrderApi,
  restaurantApi,
  type GroupOrderSummary,
  type GroupTasteCompatibility,
} from "../lib/api";
import type { MenuDish } from "../types/restaurant";

function getStoredParticipant(
  shareCode: string,
): { participantId: string; participantToken: string } | null {
  try {
    const raw = localStorage.getItem(`twiggy_group_${shareCode}`);
    return raw
      ? (JSON.parse(raw) as {
          participantId: string;
          participantToken: string;
        })
      : null;
  } catch {
    return null;
  }
}

function saveStoredParticipant(
  shareCode: string,
  data: { participantId: string; participantToken: string },
) {
  try {
    localStorage.setItem(`twiggy_group_${shareCode}`, JSON.stringify(data));
  } catch {
    // Ignore storage errors
  }
}

export function GroupOrderPage() {
  const { shareCode } = useParams<{ shareCode: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [group, setGroup] = useState<GroupOrderSummary | null>(null);
  const [menu, setMenu] = useState<MenuDish[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [participant, setParticipant] = useState<{
    participantId: string;
    participantToken: string;
  } | null>(() => (shareCode ? getStoredParticipant(shareCode) : null));
  const [joinName, setJoinName] = useState(user?.name ?? "");
  const [joining, setJoining] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [highValueConfirmed, setHighValueConfirmed] = useState(false);
  const [compat, setCompat] = useState<GroupTasteCompatibility | null>(null);

  const effectiveParticipantId =
    group?.callerParticipant !== undefined
      ? (group.callerParticipant?.id ?? null)
      : (participant?.participantId ?? null);

  const effectiveParticipantToken =
    participant &&
    (!group?.callerParticipant ||
      participant.participantId === group.callerParticipant.id)
      ? participant.participantToken
      : undefined;

  const refreshGroup = useCallback(async () => {
    if (!shareCode) return;
    const res = await groupOrderApi.get(shareCode, effectiveParticipantToken);
    setGroup(res.group);
    return res.group;
  }, [shareCode, effectiveParticipantToken]);

  useEffect(() => {
    if (!shareCode) return;
    let cancelled = false;
    const stored = getStoredParticipant(shareCode);
    Promise.all([
      groupOrderApi.get(shareCode, stored?.participantToken),
      groupCompatibilityApi.get(shareCode).catch(() => ({ compatibility: null })),
    ])
      .then(async ([res, compatRes]) => {
        if (cancelled) return;
        setGroup(res.group);
        setCompat(compatRes.compatibility);
        if (
          res.group.callerParticipant &&
          stored &&
          stored.participantId !== res.group.callerParticipant.id
        ) {
          setParticipant(null);
          try {
            localStorage.removeItem(`twiggy_group_${shareCode}`);
          } catch {
            // Ignore storage errors
          }
        }
        const menuRes = await restaurantApi.getMenu(res.group.restaurant.id, {
          onlySafe: Boolean(user),
          respectProfile: Boolean(user),
        });
        if (!cancelled) setMenu(menuRes.items);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load group order.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shareCode, user]);

  // Live collaborative polling every 4 seconds while open/locked
  useEffect(() => {
    if (!shareCode || !group) return;
    if (group.status !== "OPEN" && group.status !== "LOCKED") return;
    const timer = window.setInterval(() => {
      void refreshGroup();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [shareCode, group, refreshGroup]);

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    if (!shareCode) return;
    setJoining(true);
    setError(null);
    try {
      const res = await groupOrderApi.join(shareCode, joinName.trim());
      const stored = {
        participantId: res.participant.participantId,
        participantToken: res.participant.participantToken,
      };
      saveStoredParticipant(shareCode, stored);
      setParticipant(stored);
      await refreshGroup();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not join group order.",
      );
    } finally {
      setJoining(false);
    }
  }

  async function handleAddDish(dishId: string) {
    if (!shareCode || !group) return;
    setError(null);
    const prevGroup = group;
    const myParticipantId = effectiveParticipantId ?? "";
    const dishMeta = menu.find((d) => d.id === dishId);
    if (dishMeta && myParticipantId) {
      const existing = group.items.find(
        (i) => i.dishId === dishId && i.participantId === myParticipantId,
      );
      if (existing) {
        const nextQty = existing.quantity + 1;
        setGroup({
          ...group,
          items: group.items.map((i) =>
            i.id === existing.id
              ? { ...i, quantity: nextQty, lineTotal: i.unitPrice * nextQty }
              : i,
          ),
        });
      } else {
        setGroup({
          ...group,
          items: [
            ...group.items,
            {
              id: `optimistic-${dishId}`,
              dishId: dishMeta.id,
              dishName: dishMeta.name,
              unitPrice: dishMeta.price,
              quantity: 1,
              lineTotal: dishMeta.price,
              vegType: dishMeta.vegType,
              jainFriendly: dishMeta.jainFriendly,
              participantId: myParticipantId,
              participantName:
                group.callerParticipant?.displayName ?? user?.name ?? "You",
            },
          ],
        });
      }
    }
    try {
      const res = await groupOrderApi.addItem(
        shareCode,
        { dishId, quantity: 1 },
        effectiveParticipantToken,
      );
      setGroup(res.group);
    } catch (err) {
      setGroup(prevGroup);
      setError(
        err instanceof ApiError ? err.message : "Could not add dish.",
      );
    }
  }

  async function handleUpdateItem(itemId: string, quantity: number) {
    if (!shareCode || !group) return;
    setError(null);
    const prevGroup = group;
    setGroup({
      ...group,
      items:
        quantity <= 0
          ? group.items.filter((i) => i.id !== itemId)
          : group.items.map((i) =>
              i.id === itemId
                ? { ...i, quantity, lineTotal: i.unitPrice * quantity }
                : i,
            ),
    });
    try {
      const res = await groupOrderApi.updateItem(
        shareCode,
        itemId,
        quantity,
        effectiveParticipantToken,
      );
      setGroup(res.group);
    } catch (err) {
      setGroup(prevGroup);
      setError(
        err instanceof ApiError ? err.message : "Could not update item.",
      );
    }
  }

  async function handleToggleLock() {
    if (!shareCode || !group) return;
    setError(null);
    try {
      const res = await groupOrderApi.lock(shareCode, group.status === "OPEN");
      setGroup(res.group);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update lock state.",
      );
    }
  }

  async function handleCheckout() {
    if (!shareCode) return;
    setCheckingOut(true);
    setError(null);
    try {
      const res = await groupOrderApi.checkout(shareCode, highValueConfirmed);
      navigate(`/orders?placed=${encodeURIComponent(res.order.id)}`);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not complete group checkout.",
      );
    } finally {
      setCheckingOut(false);
    }
  }

  function handleCopyLink() {
    const url = window.location.href;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-sprout-600" />
      </main>
    );
  }

  if (!group) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12">
        <Alert
          variant="error"
          message={error ?? "Group order session not found."}
        />
        <Link
          to="/restaurants"
          className="mt-4 inline-block text-sm font-semibold text-sprout-700 hover:underline"
        >
          Browse restaurants →
        </Link>
      </main>
    );
  }

  const organizerParticipant = group.participants.find((p) => p.isOrganizer);
  const isOrganizer =
    group.callerParticipant !== undefined
      ? Boolean(group.callerParticipant?.isOrganizer)
      : Boolean(
          participant &&
            organizerParticipant &&
            participant.participantId === organizerParticipant.id,
        );
  const hasJoined =
    group.callerParticipant !== undefined
      ? Boolean(group.callerParticipant)
      : Boolean(participant) || isOrganizer;
  const isOpen = group.status === "OPEN";

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
                <Users className="h-3.5 w-3.5" />
                Group Order · {group.status}
              </span>
              <span className="text-xs text-ink-500">
                {group.participants.length} participant
                {group.participants.length === 1 ? "" : "s"}
              </span>
            </div>
            <h1 className="mt-2 font-display text-2xl font-extrabold text-ink-950 sm:text-3xl">
              {group.restaurant.name}
            </h1>
            <p className="text-xs text-ink-500">
              {group.restaurant.cuisine} · {group.restaurant.city}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center gap-2 self-start rounded-xl border border-surface-border bg-surface-canvas px-4 py-2.5 text-xs font-semibold text-ink-900 hover:bg-sprout-50 sm:self-auto"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-sprout-600" />
                Link copied!
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 text-sprout-600" />
                Copy share link
              </>
            )}
          </button>
        </div>

        {/* Participants */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-surface-border pt-4">
          {group.participants.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-surface-border bg-surface-canvas px-3 py-1 text-xs font-medium text-ink-700"
            >
              {p.displayName}
              {p.isOrganizer && (
                <span className="rounded-full bg-sprout-100 px-1.5 py-0.5 text-[10px] font-bold text-sprout-800">
                  Organizer
                </span>
              )}
            </span>
          ))}
        </div>
      </section>

      {error && (
        <Alert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      {group.status === "CHECKED_OUT" && group.orderId && (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <span>
              This group order has been placed! Order ID:{" "}
              <code className="font-mono">{group.orderId}</code>
            </span>
          </div>
          {user && (
            <Link
              to="/orders"
              className="font-semibold text-emerald-800 underline"
            >
              Track order →
            </Link>
          )}
        </div>
      )}

      {/* Join form if not yet joined */}
      {!hasJoined && isOpen && (
        <form
          onSubmit={handleJoin}
          className="flex flex-wrap items-center gap-3 rounded-3xl border border-sprout-200 bg-sprout-50/50 p-5"
        >
          <UserPlus className="h-5 w-5 text-sprout-600" />
          <input
            type="text"
            required
            value={joinName}
            onChange={(e) => setJoinName(e.target.value)}
            placeholder="Enter your name to join this group order"
            className="min-w-[220px] flex-1 rounded-xl border border-surface-border bg-white px-4 py-2 text-sm outline-none focus:border-sprout-500"
          />
          <button
            type="submit"
            disabled={joining}
            className="rounded-xl bg-sprout-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
          >
            {joining ? "Joining..." : "Join Group"}
          </button>
        </form>
      )}

      {/* Interactive Guided Group Dining Poll */}
      {shareCode && (
        <GuidedGroupPoll
          shareCode={shareCode}
          isOrganizer={isOrganizer}
          hasJoined={hasJoined}
          participantToken={effectiveParticipantToken}
          onCartUpdated={async () => {
            await refreshGroup();
          }}
          onReviewCartClick={() => {
            document
              .getElementById("group-shared-cart")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
        />
      )}

      {compat && (
        <section className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
          <h2 className="font-display text-sm font-bold text-ink-950">
            Group Taste Compatibility ({compat.participantCount} participant
            {compat.participantCount === 1 ? "" : "s"})
          </h2>
          <p className="mt-1 text-xs text-ink-600">
            Strictest diet: <strong>{compat.collectiveDiet}</strong> · Merged
            allergens:{" "}
            <strong>
              {compat.collectiveAllergens.length > 0
                ? compat.collectiveAllergens.join(", ")
                : "None"}
            </strong>{" "}
            · Lowest budget: <strong>₹{compat.lowestParticipantBudget}</strong>
          </p>
          <p className="mt-1 text-[11px] text-ink-500">
            {compat.uncertaintyNote}
          </p>
        </section>
      )}

      <div id="group-shared-cart" className="grid gap-6 lg:grid-cols-12">
        {/* Menu Picker */}
        <section className="space-y-3 lg:col-span-7">
          <h2 className="font-display text-lg font-bold text-ink-950">
            Menu · {group.restaurant.name}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {menu.slice(0, 16).map((dish) => {
              const dishImg = resolveDishImage(dish.id, dish.name);
              return (
                <div
                  key={dish.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-white p-3.5 shadow-xs"
                >
                  <div className="flex min-w-[180px] flex-1 items-center gap-3">
                    <SmartImage
                      src={dishImg.src}
                      fallbackSrc={dishImg.fallbackSrc}
                      alt={dishImg.alt}
                      className="h-14 w-14 shrink-0 rounded-xl border border-surface-border"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-bold text-ink-950">
                        {dish.name}
                      </p>
                      <p className="text-xs text-ink-500">
                        ₹{dish.price} · {dish.vegType}
                      </p>
                    </div>
                  </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <CompareDishButton
                    compact
                    dish={{
                      id: dish.id,
                      name: dish.name,
                      restaurantId: group.restaurant.id,
                      restaurantName: group.restaurant.name,
                      price: dish.price,
                      vegType: dish.vegType,
                      spiceLevel: dish.spiceLevel,
                    }}
                  />
                  {hasJoined &&
                    isOpen &&
                    (() => {
                      const myItem = group.items.find(
                        (i) =>
                          i.dishId === dish.id &&
                          i.participantId === effectiveParticipantId,
                      );
                      if (myItem) {
                        return (
                          <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sprout-300 bg-sprout-50 px-2 py-1">
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateItem(
                                  myItem.id,
                                  myItem.quantity - 1,
                                )
                              }
                              aria-label={`Decrease ${dish.name}`}
                              className="p-0.5 text-sprout-800"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[18px] text-center text-xs font-bold text-sprout-900">
                              {myItem.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateItem(
                                  myItem.id,
                                  myItem.quantity + 1,
                                )
                              }
                              aria-label={`Increase ${dish.name}`}
                              className="p-0.5 text-sprout-800"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={() => void handleAddDish(dish.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sprout-700"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Add
                        </button>
                      );
                    })()}
                </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Shared Group Cart */}
        <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card lg:col-span-5">
          <h2 className="font-display text-lg font-bold text-ink-950">
            Shared Group Cart
          </h2>

          {group.items.length === 0 ? (
            <p className="mt-4 text-xs text-ink-500">
              No items added yet. Join and add dishes from the menu!
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {group.items.map((item) => {
                const isMine =
                  effectiveParticipantId === item.participantId;
                return (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-surface-border bg-surface-canvas/50 p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-ink-950">
                        {item.dishName}
                      </p>
                      <p className="text-ink-500">
                        Added by <strong>{item.participantName}</strong> · ₹
                        {item.unitPrice}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {isMine && isOpen ? (
                        <div className="inline-flex items-center gap-1 rounded-lg border border-surface-border bg-white px-1.5 py-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateItem(item.id, item.quantity - 1)
                            }
                            aria-label="Decrease"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="min-w-[16px] text-center font-bold">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateItem(item.id, item.quantity + 1)
                            }
                            aria-label="Increase"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <span className="font-semibold">×{item.quantity}</span>
                      )}

                      <span className="font-bold text-ink-950">
                        ₹{item.lineTotal}
                      </span>

                      {isMine && isOpen && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateItem(item.id, 0)}
                          aria-label="Remove"
                          className="text-ink-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mt-5 space-y-1 border-t border-surface-border pt-4 text-xs">
            <div className="flex justify-between text-ink-500">
              <span>Subtotal</span>
              <span>₹{group.subtotal}</span>
            </div>
            <div className="flex justify-between text-ink-500">
              <span>Delivery fee</span>
              <span>
                {group.deliveryFee === 0 ? "FREE" : `₹${group.deliveryFee}`}
              </span>
            </div>
            <div className="flex justify-between pt-1 text-sm font-extrabold text-ink-950">
              <span>Group Total</span>
              <span>₹{group.totalAmount}</span>
            </div>
          </div>

          {isOrganizer &&
            (group.status === "OPEN" || group.status === "LOCKED") &&
            group.items.length > 0 && (
              <div className="mt-5 space-y-3 border-t border-surface-border pt-4">
                {group.requiresHighValueApproval && (
                  <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <input
                      type="checkbox"
                      checked={highValueConfirmed}
                      onChange={(e) => setHighValueConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4"
                    />
                    <span>
                      Group total exceeds ₹2,000. Check to explicitly approve
                      checkout.
                    </span>
                  </label>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleLock()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border px-3.5 py-2.5 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
                  >
                    {group.status === "OPEN" ? (
                      <>
                        <Lock className="h-3.5 w-3.5" />
                        Lock
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3.5 w-3.5" />
                        Unlock
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={
                      checkingOut ||
                      (group.requiresHighValueApproval && !highValueConfirmed)
                    }
                    onClick={() => void handleCheckout()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sprout-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sprout-700 disabled:opacity-60"
                  >
                    {checkingOut ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Placing...
                      </>
                    ) : (
                      `Place Group Order (₹${group.totalAmount})`
                    )}
                  </button>
                </div>
              </div>
            )}
        </section>
      </div>
    </main>
  );
}
