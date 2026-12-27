import {
  CloudRain,
  Clock,
  Flame,
  MapPin,
  Sparkles,
  Sun,
  Thermometer,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { CompareDishButton } from "./CompareDishButton";
import {
  recommendationsApi,
  type ContextualRecommendationsResponse,
} from "../lib/api";

export function ContextualRecommendations() {
  const { user } = useAuth();
  const [data, setData] = useState<ContextualRecommendationsResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    recommendationsApi
      .getContextual({ city: user?.city, limit: 4 })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.city]);

  if (loading || !data || data.items.length === 0) {
    return null;
  }

  return (
    <section className="mt-10 rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-dome-50 px-3 py-1 text-xs font-semibold text-sky-dome-600 ring-1 ring-sky-dome-200">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Smart Picks for Right Now</span>
          </div>
          <h2 className="mt-2 font-display text-xl font-bold text-ink-950">
            {data.timeContext.label} in {data.city}
          </h2>
          {data.weather && data.weatherInsight && (
            <p className="mt-0.5 text-xs font-medium text-ink-500">
              {data.weatherInsight}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-surface-canvas px-3 py-1.5 text-ink-700">
            <Clock className="h-3.5 w-3.5 text-sprout-600" />
            {data.timeContext.period}
          </span>
          {data.weather ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-sky-dome-200 bg-sky-dome-50 px-3 py-1.5 text-sky-dome-600">
              {data.weather.condition === "rainy" ? (
                <CloudRain className="h-3.5 w-3.5" />
              ) : data.weather.condition === "hot" ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Thermometer className="h-3.5 w-3.5" />
              )}
              {data.weather.temperatureC}°C · {data.weather.label}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-surface-canvas px-3 py-1.5 text-ink-500">
              <MapPin className="h-3.5 w-3.5" />
              {data.city}
            </span>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data.items.map((item) => (
          <Link
            key={item.dishId}
            to={`/restaurants/${encodeURIComponent(item.restaurantId)}`}
            className="group flex flex-col justify-between rounded-2xl border border-surface-border bg-surface-canvas/60 p-4 transition hover:-translate-y-0.5 hover:border-sprout-300 hover:bg-white hover:shadow-card"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-display text-sm font-bold text-ink-950 group-hover:text-sprout-700">
                  {item.dishName}
                </h3>
                <span className="shrink-0 font-display text-sm font-extrabold text-ink-950">
                  ₹{item.price}
                </span>
              </div>
              <p className="mt-1 text-xs text-ink-500">
                {item.restaurantName} · {item.cuisine}
              </p>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-surface-border pt-2.5 text-[11px]">
              <span className="truncate font-medium text-sprout-700">
                {item.reason}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <span className="inline-flex items-center gap-0.5 text-ink-500">
                  <Flame className="h-3 w-3 text-amber-600" />
                  {item.spiceLevel}/5
                </span>
                <CompareDishButton
                  compact
                  dish={{
                    id: item.dishId,
                    name: item.dishName,
                    restaurantId: item.restaurantId,
                    restaurantName: item.restaurantName,
                    price: item.price,
                    vegType: item.vegType,
                    spiceLevel: item.spiceLevel,
                  }}
                />
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
