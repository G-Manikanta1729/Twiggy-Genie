import {
  ChevronLeft,
  ChevronRight,
  Clock,
  List,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Store,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert } from "../components/Alert";
import { RestaurantMap } from "../components/RestaurantMap";
import { SmartImage } from "../components/SmartImage";
import { useAuth } from "../context/useAuth";
import { ApiError, restaurantApi } from "../lib/api";
import type { RestaurantCard } from "../types/restaurant";
import { resolveRestaurantImage } from "../utils/imageResolver";

const FALLBACK_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
];

function PriceBand({ band }: { band: number }) {
  return (
    <span className="text-xs font-semibold text-ink-700" aria-label={`Price tier ${band} of 3`}>
      {"₹".repeat(Math.max(1, Math.min(3, band)))}
      <span className="text-ink-400/50">
        {"₹".repeat(Math.max(0, 3 - band))}
      </span>
    </span>
  );
}

export function RestaurantsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewMode = searchParams.get("view") === "map" ? "map" : "list";
  const isGroupStartMode = searchParams.get("group") === "start";

  const [cities, setCities] = useState<string[]>(FALLBACK_CITIES);
  const [cuisines, setCuisines] = useState<string[]>([]);

  const [searchText, setSearchText] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [city, setCity] = useState<string>(() => user?.city ?? "all");
  const [cuisine, setCuisine] = useState<string>("all");
  const [onlyOpen, setOnlyOpen] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<string>("rating_desc");
  const [respectProfile, setRespectProfile] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);

  const [items, setItems] = useState<RestaurantCard[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const requestKey = `${debouncedQ}|${city}|${cuisine}|${onlyOpen}|${sortBy}|${page}|${user?.id ?? "anon"}|${respectProfile}`;
  const loading = loadedKey !== requestKey && !error;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(searchText.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    restaurantApi
      .getMetadata()
      .then((meta) => {
        if (meta.cities.length > 0) setCities(meta.cities);
        setCuisines(meta.cuisines);
      })
      .catch(() => {
        // Fallback cities already populated
      });
  }, []);

  useEffect(() => {
    let cancelled = false;

    restaurantApi
      .list({
        q: debouncedQ || undefined,
        city: city === "all" ? undefined : city,
        cuisine: cuisine === "all" ? undefined : cuisine,
        onlyOpen: onlyOpen ? true : undefined,
        respectProfile: user ? respectProfile : false,
        sortBy,
        page,
        limit: 12,
      })
      .then((res) => {
        if (!cancelled) {
          setItems(res.items);
          setTotal(res.pagination.total);
          setTotalPages(res.pagination.totalPages);
          setError(null);
          setLoadedKey(requestKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not load restaurants. Please try again.",
          );
          setLoadedKey(requestKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQ, city, cuisine, onlyOpen, sortBy, page, user, respectProfile, requestKey]);

  function resetFilters() {
    setSearchText("");
    setDebouncedQ("");
    setCity("all");
    setCuisine("all");
    setOnlyOpen(false);
    setSortBy("rating_desc");
    setPage(1);
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sprout-50 px-3 py-1 text-xs font-semibold text-sprout-700 ring-1 ring-sprout-200">
            <Store className="h-3.5 w-3.5" />
            <span>120 Partner Kitchens · 6 Cities</span>
          </span>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink-950">
            Discover Restaurants
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Browse verified kitchens with live open status, ETA estimates, and
            dietary-safe dish counts.
          </p>
        </div>

        {user && (
          <button
            type="button"
            onClick={() => {
              setRespectProfile((prev) => !prev);
              setPage(1);
            }}
            className={`inline-flex items-center gap-2 self-start rounded-xl border px-3.5 py-2 text-xs font-semibold transition sm:self-auto ${
              respectProfile
                ? "border-sprout-300 bg-sprout-50 text-sprout-800"
                : "border-surface-border bg-white text-ink-700"
            }`}
          >
            <ShieldCheck className="h-4 w-4 text-sprout-600" />
            {respectProfile
              ? `Profile Guardrails On (${user.diet}, ≤₹${user.budget})`
              : "Profile Guardrails Off"}
          </button>
        )}
      </div>

      {/* Search & Filter Bar */}
      <section className="mt-6 rounded-3xl border border-surface-border bg-white p-4 shadow-card sm:p-5">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search restaurants or cuisines..."
              aria-label="Search restaurants"
              className="w-full rounded-xl border border-surface-border bg-surface-canvas/50 py-2.5 pr-4 pl-10 text-sm text-ink-950 outline-none focus:border-sprout-500 focus:bg-white focus:ring-2 focus:ring-sprout-500/20"
            />
          </div>

          <div className="relative md:col-span-2">
            <MapPin className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by city"
              className="w-full appearance-none rounded-xl border border-surface-border bg-white py-2.5 pr-7 pl-9 text-sm font-medium text-ink-900 outline-none focus:border-sprout-500"
            >
              <option value="all">All cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={cuisine}
              onChange={(e) => {
                setCuisine(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by cuisine"
              className="w-full rounded-xl border border-surface-border bg-white px-3.5 py-2.5 text-sm font-medium text-ink-900 outline-none focus:border-sprout-500"
            >
              <option value="all">All cuisines</option>
              {cuisines.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              aria-label="Sort restaurants"
              className="w-full rounded-xl border border-surface-border bg-white px-3 py-2.5 text-sm font-medium text-ink-900 outline-none focus:border-sprout-500"
            >
              <option value="rating_desc">Top rated</option>
              <option value="price_asc">Price: Low–High</option>
              <option value="price_desc">Price: High–Low</option>
              <option value="name_asc">Name A–Z</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-surface-border pt-3 text-xs">
          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink-700">
              <input
                type="checkbox"
                checked={onlyOpen}
                onChange={(e) => {
                  setOnlyOpen(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-sprout-600 focus:ring-sprout-500"
              />
              Open now only
            </label>
          </div>

          <div className="flex items-center gap-3 text-ink-500">
            <div className="inline-flex rounded-xl border border-surface-border bg-white p-0.5">
              <button
                type="button"
                onClick={() => setSearchParams({})}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === "list"
                    ? "bg-sprout-600 text-white"
                    : "text-ink-600 hover:text-ink-950"
                }`}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setSearchParams({ view: "map" })}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  viewMode === "map"
                    ? "bg-sprout-600 text-white"
                    : "text-ink-600 hover:text-ink-950"
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                Map
              </button>
            </div>
            <span>
              {loading
                ? "Searching kitchens..."
                : `${total} restaurant${total === 1 ? "" : "s"} found`}
            </span>
            {(debouncedQ || city !== "all" || cuisine !== "all" || onlyOpen) && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-semibold text-sprout-700 hover:underline"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {isGroupStartMode && (
        <div className="mt-5 rounded-2xl border border-sprout-300 bg-sprout-50/80 px-4 py-3 text-xs text-sprout-900">
          <strong className="font-bold">Group Dining:</strong> Select any open
          restaurant below and click{" "}
          <span className="font-semibold">&quot;Start Group Order&quot;</span> on
          its menu page to generate an invitation link and dining poll for
          friends.
        </div>
      )}

      {error && (
        <div className="mt-6">
          <Alert variant="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}

      {/* Results Grid */}
      {loading ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-52 animate-pulse rounded-3xl border border-surface-border bg-white/80 p-5"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center">
          <SlidersHorizontal className="mx-auto h-8 w-8 text-ink-400" />
          <h2 className="mt-3 font-display text-lg font-bold text-ink-950">
            No matching restaurants
          </h2>
          <p className="mt-1 text-sm text-ink-500">
            Try clearing your search query or switching to &quot;All cities&quot;.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 rounded-xl bg-sprout-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sprout-700"
          >
            Reset all filters
          </button>
        </div>
      ) : viewMode === "map" ? (
        <div className="mt-6">
          <RestaurantMap restaurants={items} />
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((r) => {
            const img = resolveRestaurantImage(r.id, r.name, r.cuisine);
            return (
              <Link
                key={r.id}
                to={`/restaurants/${encodeURIComponent(r.id)}`}
                className={`group flex flex-col justify-between overflow-hidden rounded-3xl border bg-white shadow-card transition hover:-translate-y-0.5 hover:border-sprout-300 hover:shadow-elevated ${
                  r.isOpen ? "border-surface-border" : "border-slate-200 opacity-85"
                }`}
              >
                <div>
                  <div className="relative">
                    <SmartImage
                      src={img.src}
                      fallbackSrc={img.fallbackSrc}
                      alt={img.alt}
                      hoverZoom
                      className="aspect-[16/10] w-full"
                    />
                    <span
                      className={`absolute top-3 right-3 rounded-full px-2.5 py-0.5 text-[11px] font-semibold shadow-xs backdrop-blur-sm ${
                        r.isOpen
                          ? "bg-white/90 text-sprout-700 ring-1 ring-sprout-200"
                          : "bg-white/90 text-rose-700 ring-1 ring-rose-200"
                      }`}
                    >
                      {r.isOpen ? "Open" : "Closed"}
                    </span>
                  </div>

                  <div className="p-5 pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold tracking-wide text-ink-400 uppercase">
                          {r.cuisine} · {r.city}
                        </span>
                        <h2 className="mt-0.5 font-display text-lg font-bold text-ink-950 transition group-hover:text-sprout-700">
                          {r.name}
                        </h2>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        {r.rating.toFixed(1)}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface-canvas px-2.5 py-0.5 text-[11px] font-medium text-ink-700">
                        <Clock className="h-3 w-3 text-ink-400" />
                        {r.eta.etaMinutes} min
                      </span>
                      <PriceBand band={r.priceBand} />
                    </div>
                  </div>
                </div>

              <div className="mt-5 flex items-center justify-between border-t border-surface-border px-5 pt-3 pb-5 text-xs">
                <span className="font-medium text-ink-700">
                  {user && respectProfile
                    ? `${r.safeDishesCount}/${r.totalDishes} dishes match profile`
                    : `${r.totalDishes} dishes`}
                </span>
                <span className="font-semibold text-sprout-700">
                  {r.minDishPrice !== null ? `From ₹${r.minDishPrice}` : "View menu →"}
                </span>
              </div>
            </Link>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-8 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 disabled:opacity-45"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </button>
          <span className="text-xs font-semibold text-ink-700">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-surface-border bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 disabled:opacity-45"
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </main>
  );
}
