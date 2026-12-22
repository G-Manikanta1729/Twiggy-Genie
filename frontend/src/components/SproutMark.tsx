export function TwiggyLogoMark({ size = "md" }: { size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-8 w-8" : "h-10 w-10";

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sprout-600 via-emerald-600 to-sky-dome-600 text-white shadow-sm ${dim}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={size === "sm" ? "h-4.5 w-4.5" : "h-5 w-5"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Serving cloche + leaf spark */}
        <path d="M4 16h16" />
        <path d="M6 16a6 6 0 0 1 12 0" />
        <path d="M12 10V7" />
        <path d="M12 7c0-2 1.8-3.5 4-3.5 0 2.2-1.5 3.5-4 3.5Z" />
        <path d="M3 19h18" />
      </svg>
    </div>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <TwiggyLogoMark size={compact ? "sm" : "md"} />
      <div className="leading-tight">
        <span className="font-display text-lg font-extrabold tracking-tight text-ink-950">
          Twiggy Genie
        </span>
        {!compact && (
          <p className="text-[11px] font-medium text-ink-500">
            Smart Food Ordering
          </p>
        )}
      </div>
    </div>
  );
}
