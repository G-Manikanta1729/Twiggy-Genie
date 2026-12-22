import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Leaf,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Star,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { ApiError, restaurantApi } from "../lib/api";
import type { MenuDish, RestaurantMenuResponse } from "../types/restaurant";

function VegBadge({ vegType }: { vegType: MenuDish["vegType"] }) {
  const styles =
    vegType === "veg"
      ? "border-emerald-600 text-emerald-600"
      : vegType === "egg"
        ? "border-amber-600 text-amber-600"
        : "border-rose-600 text-rose-600";

  const dot =
    vegType === "veg"
      ? "bg-emerald-600"
      : vegType === "egg"
        ? "bg-amber-600"
        : "bg-rose-600";

  return (
    <span
      title={vegType}
      className={`inline-flex h-4 w-4 items-center justify-center rounded-xs border ${styles}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

export function RestaurantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { cart, addItem, updateQuantity, openDrawer } = useCart();

  const [menuData, setMenuData] = useState<RestaurantMenuResponse | null>(null);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [cartFeedback, setCartFeedback] = useState<string | null>(null);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [replacePromptDishId, setReplacePromptDishId] = useState<string | null>(
    null,
  );

  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [vegType, setVegType] = useState<string>("all");
  const [jainOnly, setJainOnly] = useState(false);
  const [maxSpice, setMaxSpice] = useState<string>("all");
  const [onlySafe, setOnlySafe] = useState(false);
  const [sortBy, setSortBy] = useState("rating_desc");

  const requestKey = `${id ?? ""}|${debouncedQ}|${vegType}|${jainOnly}|${maxSpice}|${onlySafe}|${sortBy}|${user?.id ?? "anon"}`;
  const loading = Boolean(id) && loadedKey !== requestKey && !error;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    restaurantApi
      .getMenu(id, {
        q: debouncedQ || undefined,
        vegType: vegType === "all" ? undefined : vegType,
        jainOnly: jainOnly ? true : undefined,
        maxSpice: maxSpice === "all" ? undefined : Number(maxSpice),
        onlySafe: user && onlySafe ? true : undefined,
        respectProfile: Boolean(user),
        sortBy,
      })
      .then((res) => {
        if (!cancelled) {
          setMenuData(res);
          setError(null);
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load restaurant menu.",
          );
          setLoadedKey(requestKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id, debouncedQ, vegType, jainOnly, maxSpice, onlySafe, sortBy, user, requestKey]);

  if (error) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <Link
          to="/restaurants"
          className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sprout-700 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to restaurants
        </Link>
        <Alert variant="error" message={error} />
      </main>
    );
  }

  const restaurant = menuData?.restaurant;

  async function handleAddDish(dishId: string, replaceCart = false) {
    setCartFeedback(null);
    setAddingDishId(dishId);
    try {
      await addItem(dishId, 1, replaceCart);
      setReplacePromptDishId(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === "CONFLICT") {
        setReplacePromptDishId(dishId);
      } else if (err instanceof ApiError) {
        setCartFeedback(err.message);
      } else {
        setCartFeedback("Could not add item to cart.");
      }
    } finally {
      setAddingDishId(null);
    }
  }

  async function handleStepQuantity(dishId: string, nextQuantity: number) {
    setCartFeedback(null);
    setAddingDishId(dishId);
    try {
      await updateQuantity(dishId, nextQuantity);
    } catch (err) {
      setCartFeedback(
        err instanceof ApiError ? err.message : "Could not update quantity.",
      );
    } finally {
      setAddingDishId(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <Link
        to="/restaurants"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-sprout-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to restaurants
      </Link>

      {/* Restaurant Header */}
      {restaurant ? (
        <section className="mt-4 rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-500">
                <span>{restaurant.cuisine}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {restaurant.city}
                </span>
                <span>·</span>
                <span>Hours: {restaurant.openHours}</span>
              </div>
              <h1 className="mt-1.5 font-display text-3xl font-extrabold tracking-tight text-ink-950">
                {restaurant.name}
              </h1>
              {/* Rendered strictly as plain text */}
              <p className="mt-2 max-w-2xl text-sm text-ink-500">
                {restaurant.description}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-800">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                {restaurant.rating.toFixed(1)}
              </span>
              <span
                className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                  restaurant.isOpen
                    ? "bg-sprout-100 text-sprout-800"
                    : "bg-rose-100 text-rose-800"
                }`}
              >
                {restaurant.isOpen ? "Open Now" : "Currently Closed"}
              </span>
            </div>
          </div>

          {!restaurant.isOpen && (
            <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>
                This restaurant is currently closed and cannot accept new orders.
              </span>
            </div>
          )}
        </section>
      ) : (
        <div className="mt-4 h-36 animate-pulse rounded-3xl border border-surface-border bg-white/80" />
      )}

      {/* Menu Filters */}
      <section className="mt-6 rounded-3xl border border-surface-border bg-white p-4 shadow-card sm:p-5">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search dishes..."
              aria-label="Search menu dishes"
              className="w-full rounded-xl border border-surface-border bg-surface-canvas/50 py-2 pr-3 pl-10 text-sm outline-none focus:border-sprout-500 focus:bg-white"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={vegType}
              onChange={(e) => setVegType(e.target.value)}
              aria-label="Filter by dish dietary type"
              className="w-full rounded-xl border border-surface-border bg-white px-3 py-2 text-sm font-medium outline-none focus:border-sprout-500"
            >
              <option value="all">All dish types</option>
              <option value="veg">Veg only</option>
              <option value="egg">Egg only</option>
              <option value="nonveg">Non-veg only</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={maxSpice}
              onChange={(e) => setMaxSpice(e.target.value)}
              aria-label="Maximum spice level"
              className="w-full rounded-xl border border-surface-border bg-white px-3 py-2 text-sm font-medium outline-none focus:border-sprout-500"
            >
              <option value="all">Any spice</option>
              <option value="1">Mild (≤1)</option>
              <option value="3">Medium (≤3)</option>
              <option value="5">All (≤5)</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort menu"
              className="w-full rounded-xl border border-surface-border bg-white px-3 py-2 text-sm font-medium outline-none focus:border-sprout-500"
            >
              <option value="rating_desc">Top rated</option>
              <option value="price_asc">Price: Low–High</option>
              <option value="price_desc">Price: High–Low</option>
              <option value="spice_asc">Mildest first</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-surface-border pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink-700">
              <input
                type="checkbox"
                checked={jainOnly}
                onChange={(e) => setJainOnly(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sprout-600"
              />
              Jain-friendly only
            </label>

            {user && (
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink-700">
                <input
                  type="checkbox"
                  checked={onlySafe}
                  onChange={(e) => setOnlySafe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sprout-600"
                />
                Hide dishes blocked by my profile ({user.diet}, ≤₹{user.budget})
              </label>
            )}
          </div>

          <span className="text-ink-500">
            {menuData ? `${menuData.totalCount} dishes` : ""}
          </span>
        </div>
      </section>

      {/* Menu Grid */}
      {cartFeedback && (
        <div className="mt-4">
          <Alert
            variant="error"
            message={cartFeedback}
            onDismiss={() => setCartFeedback(null)}
          />
        </div>
      )}

      {replacePromptDishId && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <span>
            Your cart already has items from{" "}
            <strong>{cart?.restaurant?.name ?? "another restaurant"}</strong>.
            Replace your cart with this item?
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setReplacePromptDishId(null)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold"
            >
              Keep existing
            </button>
            <button
              type="button"
              onClick={() => handleAddDish(replacePromptDishId, true)}
              className="rounded-lg bg-sprout-600 px-3 py-1.5 font-semibold text-white"
            >
              Replace cart
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-40 animate-pulse rounded-2xl border border-surface-border bg-white/80"
            />
          ))}
        </div>
      ) : menuData && menuData.items.length === 0 ? (
        <div className="mt-6 rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
          <p className="font-display text-base font-bold text-ink-950">
            No dishes match these filters
          </p>
          <p className="mt-1 text-xs text-ink-500">
            Adjust your dietary, spice, or search filters to see more dishes.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {menuData?.items.map((dish) => (
            <article
              key={dish.id}
              className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs transition ${
                dish.safety.safe
                  ? "border-surface-border"
                  : "border-rose-200 bg-rose-50/20"
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <VegBadge vegType={dish.vegType} />
                    <h2 className="font-display text-base font-bold text-ink-950">
                      {dish.name}
                    </h2>
                  </div>
                  <span className="font-display text-base font-extrabold text-ink-950">
                    ₹{dish.price}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-medium text-ink-700">
                  {dish.jainFriendly && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sprout-50 px-2 py-0.5 text-sprout-700 ring-1 ring-sprout-200">
                      <Leaf className="h-3 w-3" />
                      Jain-friendly
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface-canvas px-2 py-0.5">
                    <Flame className="h-3 w-3 text-amber-600" />
                    Spice {dish.spiceLevel}/5
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface-canvas px-2 py-0.5">
                    <Clock className="h-3 w-3 text-ink-400" />
                    {dish.eta.etaMinutes} min
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface-canvas px-2 py-0.5">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    {dish.rating.toFixed(1)}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {dish.allergens.length === 0 ? (
                    <span className="text-[11px] text-ink-400">
                      No declared common allergens
                    </span>
                  ) : (
                    dish.allergens.map((allergen) => (
                      <span
                        key={allergen}
                        className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                      >
                        Contains {allergen.replace("_", " ")}
                      </span>
                    ))
                  )}
                </div>
              </div>

              {user && (
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-surface-border pt-3">
                  {dish.safety.safe ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sprout-700">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Safe for your profile
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {dish.safety.reasons.join(" · ")}
                    </span>
                  )}

                  {restaurant?.isOpen && dish.safety.safe && (
                    (() => {
                      const inCart = cart?.items.find((c) => c.dishId === dish.id);
                      const isBusy = addingDishId === dish.id;
                      if (inCart) {
                        return (
                          <div className="inline-flex items-center gap-1.5 rounded-xl border border-sprout-300 bg-sprout-50 px-2 py-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleStepQuantity(dish.id, inCart.quantity - 1)
                              }
                              aria-label={`Decrease ${dish.name}`}
                              className="p-0.5 text-sprout-800"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-[18px] text-center text-xs font-bold text-sprout-900">
                              {inCart.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleStepQuantity(dish.id, inCart.quantity + 1)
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
                          disabled={isBusy}
                          onClick={() => handleAddDish(dish.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sprout-700 disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShoppingBag className="h-3.5 w-3.5" />
                          )}
                          Add
                        </button>
                      );
                    })()
                  )}
                </div>
              )}

              {!user && restaurant?.isOpen && (
                <div className="mt-3 flex justify-end border-t border-surface-border pt-2.5">
                  <Link
                    to="/login"
                    className="text-xs font-semibold text-sprout-700 hover:underline"
                  >
                    Sign in to order
                  </Link>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {cart && cart.itemCount > 0 && (
        <div className="mt-8 flex justify-end">
          <button
            type="button"
            onClick={openDrawer}
            className="inline-flex items-center gap-2 rounded-xl bg-ink-950 px-5 py-3 text-sm font-semibold text-white shadow-card hover:bg-ink-900"
          >
            <ShoppingBag className="h-4 w-4 text-sprout-400" />
            View Cart ({cart.itemCount} item{cart.itemCount === 1 ? "" : "s"} · ₹
            {cart.totalAmount})
          </button>
        </div>
      )}
    </main>
  );
}
