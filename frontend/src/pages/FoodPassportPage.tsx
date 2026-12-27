import {
  Award,
  ChefHat,
  Compass,
  Flame,
  Loader2,
  Lock,
  Sparkles,
  Store,
  Utensils,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "../components/Alert";
import { ApiError, passportApi, type FoodPassportResponse } from "../lib/api";

export function FoodPassportPage() {
  const [passport, setPassport] = useState<FoodPassportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    passportApi
      .get()
      .then((res) => {
        if (!cancelled) setPassport(res.passport);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load your Food Passport.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
            <Compass className="h-3.5 w-3.5" />
            Food Passport
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink-950">
            Food Passport – Your Personalized Dining Journey
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Verified milestones, cuisines, and dishes from your completed
            orders.
          </p>
        </div>

        <Link
          to="/restaurants"
          className="rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sprout-700"
        >
          Explore New Restaurants
        </Link>
      </div>

      {error && (
        <div className="mt-6">
          <Alert variant="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      {loading ? (
        <div className="mt-12 flex items-center justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-sprout-600" />
        </div>
      ) : passport ? (
        <div className="mt-8 space-y-8">
          {/* Stats Overview */}
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <Store className="h-4 w-4 text-sprout-600" />
                Restaurants Visited
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                {passport.stats.restaurantsVisitedCount}
              </p>
            </div>
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <ChefHat className="h-4 w-4 text-sprout-600" />
                Cuisines Explored
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                {passport.stats.cuisinesExploredCount}
              </p>
            </div>
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <Utensils className="h-4 w-4 text-sprout-600" />
                Dishes Tried
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                {passport.stats.dishesTriedCount}
              </p>
            </div>
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <Flame className="h-4 w-4 text-amber-500" />
                Spicy Dishes Tried
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                {passport.stats.spicyDishesCount}
              </p>
            </div>
          </section>

          {/* Achievements */}
          <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-sprout-600" />
                <h2 className="font-display text-lg font-bold text-ink-950">
                  Achievements
                </h2>
              </div>
              <span className="text-xs font-semibold text-ink-500">
                {passport.achievements.filter((a) => a.unlocked).length} /{" "}
                {passport.achievements.length} unlocked
              </span>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {passport.achievements.map((ach) => (
                <div
                  key={ach.key}
                  className={`rounded-2xl border p-4 transition ${
                    ach.unlocked
                      ? "border-sprout-300 bg-sprout-50/70"
                      : "border-surface-border bg-surface-canvas/60"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-ink-950">
                      {ach.title}
                    </span>
                    {ach.unlocked ? (
                      <Award className="h-4 w-4 text-sprout-600" />
                    ) : (
                      <Lock className="h-4 w-4 text-ink-400" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-ink-600">{ach.description}</p>
                  <div className="mt-3">
                    <div className="flex justify-between text-[11px] font-semibold text-ink-600">
                      <span>
                        {Math.min(ach.current, ach.target)} / {ach.target}
                      </span>
                      <span>{ach.progressPct}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${
                          ach.unlocked ? "bg-sprout-600" : "bg-sprout-400"
                        }`}
                        style={{ width: `${ach.progressPct}%` }}
                      />
                    </div>
                  </div>
                  {ach.unlocked && ach.earnedAt && (
                    <p className="mt-2 text-[10px] font-medium text-sprout-800">
                      Earned {new Date(ach.earnedAt).toLocaleDateString()}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {passport.stats.completedOrdersCount === 0 ? (
            <section className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
              <Compass className="mx-auto h-9 w-9 text-ink-400" />
              <h2 className="mt-3 font-display text-lg font-bold text-ink-950">
                Your Food Passport is ready for its first stamp
              </h2>
              <p className="mt-1 text-sm text-ink-500">
                Complete a delivered order to record visited restaurants,
                cuisines, and unlock achievements. Cancelled or unplaced carts
                never count.
              </p>
              <Link
                to="/restaurants"
                className="mt-5 inline-flex rounded-xl bg-sprout-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sprout-700"
              >
                Browse Restaurants
              </Link>
            </section>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Cuisines Explored & Most Ordered */}
              <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
                <h2 className="font-display text-lg font-bold text-ink-950">
                  Cuisines &amp; Favorites
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {passport.cuisinesExplored.map((c) => (
                    <span
                      key={c.cuisine}
                      className="rounded-full border border-sprout-200 bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-800"
                    >
                      {c.cuisine} · {c.orderCount}
                    </span>
                  ))}
                </div>

                <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-ink-500">
                  Most Frequently Ordered Dishes
                </h3>
                <div className="mt-2 space-y-2">
                  {passport.mostOrderedDishes.map((d) => (
                    <div
                      key={d.dishId}
                      className="flex items-center justify-between rounded-xl border border-surface-border bg-surface-canvas px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-ink-950">
                        {d.dishName}
                      </span>
                      <span className="text-ink-600">
                        {d.totalQuantity}× ordered
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Recent Activity & Suggestions */}
              <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
                <h2 className="font-display text-lg font-bold text-ink-950">
                  Recent Dining Activity
                </h2>
                <div className="mt-3 space-y-2">
                  {passport.recentActivity.map((act) => (
                    <div
                      key={act.orderId}
                      className="flex items-center justify-between rounded-xl border border-surface-border bg-surface-canvas px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-bold text-ink-950">
                          {act.restaurantName}
                        </p>
                        <p className="text-ink-500">
                          {act.cuisine} · {act.itemCount} item(s) ·{" "}
                          {new Date(act.deliveredAt).toLocaleDateString()}
                        </p>
                      </div>
                      <span className="font-bold text-ink-900">
                        ₹{act.totalAmount}
                      </span>
                    </div>
                  ))}
                </div>

                {passport.discoverySuggestions.newRestaurants.length > 0 && (
                  <div className="mt-5 border-t border-surface-border pt-4">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-sprout-700">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Unexplored Restaurants to Try</span>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {passport.discoverySuggestions.newRestaurants.map((r) => (
                        <Link
                          key={r.id}
                          to={`/restaurants/${r.id}`}
                          className="flex items-center justify-between rounded-xl border border-surface-border bg-white px-3 py-2 text-xs hover:border-sprout-300 hover:bg-sprout-50/40"
                        >
                          <span className="font-semibold text-ink-900">
                            {r.name} ({r.cuisine})
                          </span>
                          <span className="text-sprout-700">
                            ★ {r.rating.toFixed(1)} →
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      ) : null}
    </main>
  );
}
