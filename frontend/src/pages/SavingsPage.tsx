import {
  BarChart3,
  Loader2,
  PiggyBank,
  Receipt,
  TrendingUp,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "../components/Alert";
import {
  ApiError,
  savingsApi,
  type DiningSavingsResponse,
} from "../lib/api";

export function SavingsPage() {
  const [summary, setSummary] = useState<DiningSavingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    savingsApi
      .get()
      .then((res) => {
        if (!cancelled) setSummary(res.summary);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load dining savings.",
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

  const maxMonthSpend = summary
    ? Math.max(1, ...summary.spendingByMonth.map((m) => m.totalSpent))
    : 1;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
            <PiggyBank className="h-3.5 w-3.5" />
            Dining Savings Tracker
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-ink-950">
            Spending &amp; Verified Savings
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Financially accurate totals from delivered orders only.
          </p>
        </div>

        <Link
          to="/orders"
          className="rounded-xl border border-surface-border bg-white px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-surface-canvas"
        >
          View Orders
        </Link>
      </div>

      {error && (
        <div className="mt-5">
          <Alert variant="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      {loading ? (
        <div className="mt-12 flex items-center justify-center py-16">
          <Loader2 className="h-7 w-7 animate-spin text-sprout-600" />
        </div>
      ) : summary ? (
        <div className="mt-8 space-y-8">
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <Receipt className="h-4 w-4 text-sprout-600" />
                Total Completed Spend
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                ₹{summary.totalSpent.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <TrendingUp className="h-4 w-4 text-sprout-600" />
                Delivered Orders
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                {summary.completedOrdersCount}
              </p>
            </div>
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <BarChart3 className="h-4 w-4 text-sky-dome-600" />
                Avg Order Value
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                ₹{summary.averageOrderValue.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="rounded-3xl border border-surface-border bg-white p-5 shadow-card">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-500">
                <PiggyBank className="h-4 w-4 text-emerald-600" />
                Verified Savings
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold text-ink-950">
                ₹{summary.verifiedDiscountSavings.toLocaleString("en-IN")}
              </p>
            </div>
          </section>

          <div className="rounded-2xl border border-surface-border bg-white px-4 py-3 text-xs text-ink-600">
            {summary.savingsNote}
          </div>

          {summary.completedOrdersCount === 0 ? (
            <section className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
              <PiggyBank className="mx-auto h-9 w-9 text-ink-400" />
              <h2 className="mt-3 font-display text-lg font-bold text-ink-950">
                No completed spending yet
              </h2>
              <p className="mt-1 text-sm text-ink-500">
                Cancelled orders and unplaced carts are excluded. Complete a
                delivered order to see monthly and restaurant breakdowns.
              </p>
            </section>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
                <h2 className="font-display text-lg font-bold text-ink-950">
                  Monthly Spending
                </h2>
                <div className="mt-4 space-y-3">
                  {summary.spendingByMonth.map((m) => (
                    <div key={m.month} className="space-y-1">
                      <div className="flex justify-between text-xs font-semibold text-ink-700">
                        <span>{m.month}</span>
                        <span>
                          ₹{m.totalSpent.toLocaleString("en-IN")} ({m.orderCount}{" "}
                          order{m.orderCount === 1 ? "" : "s"})
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-sprout-600"
                          style={{
                            width: `${Math.round((m.totalSpent / maxMonthSpend) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-3xl border border-surface-border bg-white p-6 shadow-card">
                <h2 className="font-display text-lg font-bold text-ink-950">
                  Spending by Restaurant
                </h2>
                <div className="mt-4 space-y-2.5">
                  {summary.spendingByRestaurant.map((r) => (
                    <div
                      key={r.restaurantId}
                      className="flex items-center justify-between rounded-xl border border-surface-border bg-surface-canvas px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-bold text-ink-950">
                          {r.restaurantName}
                        </p>
                        <p className="text-ink-500">
                          {r.cuisine} · {r.orderCount} order
                          {r.orderCount === 1 ? "" : "s"}
                        </p>
                      </div>
                      <span className="font-bold text-ink-950">
                        ₹{r.totalSpent.toLocaleString("en-IN")}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      ) : null}
    </main>
  );
}
