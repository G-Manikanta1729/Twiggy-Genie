import { MapPin, Star } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { RestaurantCard } from "../types/restaurant";
import { resolveRestaurantImage } from "../utils/imageResolver";
import { SmartImage } from "./SmartImage";

interface RestaurantMapProps {
  restaurants: RestaurantCard[];
}

function hasValidCoords(r: RestaurantCard): boolean {
  return (
    typeof r.lat === "number" &&
    typeof r.lng === "number" &&
    Number.isFinite(r.lat) &&
    Number.isFinite(r.lng) &&
    (r.lat !== 0 || r.lng !== 0)
  );
}

export function RestaurantMap({ restaurants }: RestaurantMapProps) {
  const mappable = restaurants.filter(hasValidCoords);
  const unmapped = restaurants.filter((r) => !hasValidCoords(r));
  const [selectedId, setSelectedId] = useState<string | null>(
    mappable[0]?.id ?? null,
  );

  const selected =
    mappable.find((r) => r.id === selectedId) ?? mappable[0] ?? null;

  if (mappable.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-surface-border bg-white p-10 text-center text-sm text-ink-500">
        No restaurants with verified map coordinates match the current filters.
      </div>
    );
  }

  const lats = mappable.map((r) => r.lat);
  const lngs = mappable.map((r) => r.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = Math.max(0.01, maxLat - minLat);
  const lngSpan = Math.max(0.01, maxLng - minLng);

  const project = (lat: number, lng: number) => {
    const x = 8 + ((lng - minLng) / lngSpan) * 84;
    const y = 90 - ((lat - minLat) / latSpan) * 80;
    return { x, y };
  };

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* Interactive Coordinate Map */}
      <div className="relative overflow-hidden rounded-3xl border border-surface-border bg-gradient-to-br from-sky-dome-50/70 via-white to-sprout-50/70 p-4 shadow-card lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink-700">
            <MapPin className="h-4 w-4 text-sprout-600" />
            <span>
              Verified Restaurant Coordinates ({mappable.length} mapped)
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-ink-600">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-sprout-600" /> Open
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Closed
            </span>
          </div>
        </div>

        <div className="relative h-[360px] w-full overflow-hidden rounded-2xl border border-surface-border bg-white/90 sm:h-[420px]">
          {/* Subtle coordinate grid */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-40"
            aria-hidden="true"
          >
            {[20, 40, 60, 80].map((pos) => (
              <g key={pos}>
                <line
                  x1={pos}
                  y1={0}
                  x2={pos}
                  y2={100}
                  stroke="#cbd5e1"
                  strokeWidth="0.25"
                  strokeDasharray="1 1"
                />
                <line
                  x1={0}
                  y1={pos}
                  x2={100}
                  y2={pos}
                  stroke="#cbd5e1"
                  strokeWidth="0.25"
                  strokeDasharray="1 1"
                />
              </g>
            ))}
          </svg>

          {mappable.map((r) => {
            const { x, y } = project(r.lat, r.lng);
            const isSelected = selected?.id === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                aria-label={`${r.name}, ${r.cuisine}, ${r.isOpen ? "Open" : "Closed"}`}
                style={{ left: `${x}%`, top: `${y}%` }}
                className={`group absolute -translate-x-1/2 -translate-y-1/2 transition-transform ${
                  isSelected ? "z-20 scale-125" : "z-10 hover:z-20 hover:scale-110"
                }`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white shadow-md ${
                    isSelected
                      ? "bg-ink-950 text-white ring-4 ring-sprout-300"
                      : r.isOpen
                        ? "bg-sprout-600 text-white"
                        : "bg-slate-400 text-white"
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5" />
                </span>
                <span className="pointer-events-none absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink-950 px-2 py-0.5 text-[10px] font-semibold text-white shadow group-hover:block">
                  {r.name}
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-2 text-[11px] text-ink-500">
          Bounds: {minLat.toFixed(3)}°N – {maxLat.toFixed(3)}°N,{" "}
          {minLng.toFixed(3)}°E – {maxLng.toFixed(3)}°E
        </p>
      </div>

      {/* Selected Restaurant Card & Unmapped List */}
      <div className="space-y-4">
        {selected && (
          <div className="overflow-hidden rounded-3xl border border-surface-border bg-white shadow-card">
            <SmartImage
              src={resolveRestaurantImage(selected.id, selected.name, selected.cuisine).src}
              fallbackSrc={
                resolveRestaurantImage(selected.id, selected.name, selected.cuisine)
                  .fallbackSrc
              }
              alt={`${selected.name} — ${selected.cuisine}`}
              className="aspect-[16/9] w-full"
            />
            <div className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    selected.isOpen
                      ? "bg-sprout-100 text-sprout-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {selected.isOpen ? "Open now" : "Closed"}
                </span>
                <h2 className="mt-2 font-display text-lg font-bold text-ink-950">
                  {selected.name}
                </h2>
                <p className="text-xs text-ink-500">
                  {selected.cuisine} · {selected.city}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {selected.rating.toFixed(1)}
              </span>
            </div>

            <div className="mt-3 space-y-1 text-xs text-ink-600">
              <p>
                Coordinates: {selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}
              </p>
              <p>
                ETA: {selected.eta.etaMinutes} min · {selected.safeDishesCount}{" "}
                safe dishes
              </p>
            </div>

            <Link
              to={`/restaurants/${selected.id}`}
              className="mt-4 inline-flex w-full items-center justify-center rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sprout-700"
            >
              Open Restaurant Menu
            </Link>
            </div>
          </div>
        )}

        {unmapped.length > 0 && (
          <div className="rounded-3xl border border-surface-border bg-white p-4 shadow-card">
            <p className="text-xs font-bold text-ink-700">
              Restaurants without map coordinates ({unmapped.length})
            </p>
            <div className="mt-2 space-y-1.5">
              {unmapped.map((r) => (
                <Link
                  key={r.id}
                  to={`/restaurants/${r.id}`}
                  className="flex items-center justify-between rounded-xl bg-surface-canvas px-3 py-2 text-xs hover:bg-sprout-50"
                >
                  <span className="font-semibold text-ink-900">{r.name}</span>
                  <span className="text-ink-500">{r.city}</span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
