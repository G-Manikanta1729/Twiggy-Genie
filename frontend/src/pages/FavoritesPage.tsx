import {
  Bell,
  Heart,
  Loader2,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  Store,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "../components/Alert";
import { CompareDishButton } from "../components/CompareDishButton";
import { SmartImage } from "../components/SmartImage";
import { useCart } from "../context/useCart";
import {
  ApiError,
  favoritesApi,
  type FavoritesOverviewResponse,
} from "../lib/api";
import {
  resolveDishImage,
  resolveRestaurantImage,
} from "../utils/imageResolver";

export function FavoritesPage() {
  const { cart, addItem, updateQuantity } = useCart();
  const [data, setData] = useState<FavoritesOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadFavorites = useCallback(async () => {
    try {
      const res = await favoritesApi.list();
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not load favorites.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadFavorites();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadFavorites]);

  async function handleRemoveRestaurant(id: string) {
    setBusyId(id);
    try {
      await favoritesApi.removeRestaurant(id);
      await loadFavorites();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveDish(id: string) {
    setBusyId(id);
    try {
      await favoritesApi.removeDish(id);
      await loadFavorites();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnfollow(id: string) {
    setBusyId(id);
    try {
      await favoritesApi.unfollow(id);
      await loadFavorites();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to unfollow.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddDishToCart(dishId: string) {
    setError(null);
    try {
      await addItem(dishId, 1);
      setFeedback("Updated cart.");
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not add dish to cart.",
      );
    }
  }

  async function handleStepFavoriteQty(dishId: string, nextQty: number) {
    setError(null);
    try {
      await updateQuantity(dishId, nextQty);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not update quantity.",
      );
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
            <Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500" />
            Saved &amp; Followed
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink-950">
            Your Favorites
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Saved kitchens, favorite dishes, and closed-restaurant alerts.
          </p>
        </div>

        <Link
          to="/restaurants"
          className="rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sprout-700"
        >
          Discover More
        </Link>
      </div>

      {error && (
        <div className="mt-5">
          <Alert variant="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}
      {feedback && (
        <div className="mt-5">
          <Alert
            variant="success"
            message={feedback}
            onDismiss={() => setFeedback(null)}
          />
        </div>
      )}

      {loading ? (
        <div className="mt-12 flex items-center justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-sprout-600" />
        </div>
      ) : data ? (
        <div className="mt-8 space-y-8">
          {/* Favorite Restaurants */}
          <section>
            <h2 className="font-display text-lg font-bold text-ink-950">
              Favorite Restaurants ({data.restaurants.length})
            </h2>
            {data.restaurants.length === 0 ? (
              <div className="mt-3 rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center text-sm text-ink-500">
                No favorite restaurants saved yet. Tap the heart icon on any
                restaurant to save it here.
              </div>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.restaurants.map((r) => {
                  const img = resolveRestaurantImage(r.id, r.name, r.cuisine);
                  return (
                    <div
                      key={r.id}
                      className="overflow-hidden rounded-3xl border border-surface-border bg-white shadow-card"
                    >
                      <SmartImage
                        src={img.src}
                        fallbackSrc={img.fallbackSrc}
                        alt={img.alt}
                        className="aspect-[16/9] w-full"
                      />
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-semibold text-ink-400 uppercase">
                              {r.cuisine} · {r.city}
                            </p>
                            <Link
                              to={`/restaurants/${r.id}`}
                              className="font-display text-base font-bold text-ink-950 hover:text-sprout-700"
                            >
                              {r.name}
                            </Link>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {r.rating.toFixed(1)}
                          </span>
                        </div>
                        <div className="mt-3 flex items-center justify-between">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              r.isOpen
                                ? "bg-sprout-50 text-sprout-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {r.isOpen ? "Open" : "Closed"}
                          </span>
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void handleRemoveRestaurant(r.id)}
                            aria-label={`Remove ${r.name} from favorites`}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Favorite Dishes */}
          <section>
            <h2 className="font-display text-lg font-bold text-ink-950">
              Favorite Dishes ({data.dishes.length})
            </h2>
            {data.dishes.length === 0 ? (
              <div className="mt-3 rounded-3xl border border-dashed border-surface-border bg-white p-8 text-center text-sm text-ink-500">
                No favorite dishes saved yet.
              </div>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {data.dishes.map((d) => {
                  const dishImg = resolveDishImage(d.id, d.name);
                  return (
                    <div
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-surface-border bg-white p-4 shadow-xs"
                    >
                      <div className="flex min-w-[180px] flex-1 items-center gap-3">
                        <SmartImage
                          src={dishImg.src}
                          fallbackSrc={dishImg.fallbackSrc}
                          alt={dishImg.alt}
                          className="h-16 w-16 shrink-0 rounded-xl border border-surface-border"
                        />
                        <div className="min-w-0">
                          <Link
                            to={`/restaurants/${d.restaurant.id}`}
                            className="block truncate font-display text-sm font-bold text-ink-950 hover:text-sprout-700"
                          >
                            {d.name}
                          </Link>
                          <p className="text-xs text-ink-500">
                            {d.restaurant.name} · ₹{d.price}
                          </p>
                          {!d.available && (
                            <p className="text-[11px] font-semibold text-rose-600">
                              Currently unavailable (restaurant closed)
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <CompareDishButton
                          compact
                          dish={{
                            id: d.id,
                            name: d.name,
                            restaurantId: d.restaurant.id,
                            restaurantName: d.restaurant.name,
                            price: d.price,
                          }}
                        />
                        {d.available &&
                          d.safety.safe &&
                          (() => {
                            const inCart = cart?.items.find(
                              (c) => c.dishId === d.id,
                            );
                            if (inCart) {
                              return (
                                <div className="inline-flex items-center gap-1.5 rounded-xl border border-sprout-300 bg-sprout-50 px-2 py-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleStepFavoriteQty(
                                        d.id,
                                        inCart.quantity - 1,
                                      )
                                    }
                                    aria-label={`Decrease ${d.name}`}
                                    className="p-0.5 text-sprout-800"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <span className="min-w-[18px] text-center text-xs font-bold text-sprout-900">
                                    {inCart.quantity}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleStepFavoriteQty(
                                        d.id,
                                        inCart.quantity + 1,
                                      )
                                    }
                                    aria-label={`Increase ${d.name}`}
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
                                onClick={() => void handleAddDishToCart(d.id)}
                                className="inline-flex items-center gap-1 rounded-xl bg-sprout-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sprout-700"
                              >
                                <ShoppingBag className="h-3.5 w-3.5" />
                                Add
                              </button>
                            );
                          })()}
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => void handleRemoveDish(d.id)}
                          aria-label={`Remove ${d.name} from favorites`}
                          className="rounded-xl p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Followed Restaurants (Availability Alerts) */}
          <section>
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-sprout-600" />
              <h2 className="font-display text-lg font-bold text-ink-950">
                Availability Alerts ({data.followedRestaurants.length})
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-ink-500">
              Followed kitchens trigger an in-app notification when their
              verified status changes from closed to open.
            </p>
            {data.followedRestaurants.length === 0 ? (
              <div className="mt-3 rounded-3xl border border-dashed border-surface-border bg-white p-6 text-center text-xs text-ink-500">
                Not following any closed restaurants right now.
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.followedRestaurants.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between rounded-2xl border border-surface-border bg-white p-4 shadow-xs"
                  >
                    <div className="min-w-0">
                      <Link
                        to={`/restaurants/${f.id}`}
                        className="flex items-center gap-1.5 font-display text-sm font-bold text-ink-950 hover:text-sprout-700"
                      >
                        <Store className="h-3.5 w-3.5 text-sprout-600" />
                        <span className="truncate">{f.name}</span>
                      </Link>
                      <p className="text-xs text-ink-500">
                        {f.city} · {f.isOpen ? "Now Open" : "Currently Closed"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === f.id}
                      onClick={() => void handleUnfollow(f.id)}
                      className="rounded-lg border border-surface-border px-2.5 py-1 text-xs font-semibold text-ink-600 hover:bg-surface-canvas"
                    >
                      Unfollow
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
