import {
  ArrowRight,
  ShieldCheck,
  SlidersHorizontal,
  Sprout,
  Wallet,
} from "lucide-react";
import { useEffect, useState } from "react";
import sproutMascot from "../assets/sprout-mascot.jpg";

const CAPABILITIES = [
  {
    icon: SlidersHorizontal,
    title: "Your Preferences",
    description: "Food discovery tailored to your dietary choices.",
    accent: "text-sprout-700 bg-sprout-100 border-sprout-200",
  },
  {
    icon: ShieldCheck,
    title: "Your Safety",
    description: "Strictly respecting allergies and dietary restrictions.",
    accent: "text-amber-700 bg-amber-50 border-amber-200",
  },
  {
    icon: Wallet,
    title: "Your Budget",
    description: "Discovering meals within your spending preferences.",
    accent: "text-sky-dome-600 bg-sky-dome-100 border-sky-dome-200",
  },
] as const;

interface SproutWelcomeProps {
  onComplete: () => void;
}

export function SproutWelcome({ onComplete }: SproutWelcomeProps) {
  const [reducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  const [visibleSteps, setVisibleSteps] = useState<number>(() =>
    reducedMotion ? 3 : 0,
  );
  const [userInteracted, setUserInteracted] = useState(false);

  // Staggered reveal of the 3 capabilities
  useEffect(() => {
    if (reducedMotion) return;

    const t1 = window.setTimeout(() => setVisibleSteps(1), 650);
    const t2 = window.setTimeout(() => setVisibleSteps(2), 1300);
    const t3 = window.setTimeout(() => setVisibleSteps(3), 1950);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [reducedMotion]);

  // Automatic transition after ~5.5 seconds unless the user interacts
  useEffect(() => {
    if (userInteracted) return;

    const autoTimer = window.setTimeout(() => {
      onComplete();
    }, 5500);

    return () => window.clearTimeout(autoTimer);
  }, [userInteracted, onComplete]);

  function markInteracted() {
    if (!userInteracted) {
      setUserInteracted(true);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Twiggy Genie with Sprout"
      onPointerDown={markInteracted}
      onKeyDown={markInteracted}
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-gradient-to-br from-sky-dome-100 via-surface-canvas to-sprout-100 px-4 py-6 sm:px-8 sm:py-8"
    >
      {/* Soft ambient lighting & minimal particles */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-sky-dome-200/45 blur-3xl" />
        <div className="absolute right-1/5 bottom-0 h-80 w-80 rounded-full bg-sprout-200/45 blur-3xl" />
        <span className="animate-particle-drift absolute top-[18%] left-[16%] h-2 w-2 rounded-full bg-sprout-400/50" />
        <span
          className="animate-particle-drift absolute top-[26%] right-[18%] h-2.5 w-2.5 rounded-full bg-sky-dome-500/40"
          style={{ animationDelay: "1.4s" }}
        />
        <span
          className="animate-particle-drift absolute bottom-[22%] left-[22%] h-1.5 w-1.5 rounded-full bg-emerald-400/55"
          style={{ animationDelay: "2.3s" }}
        />
      </div>

      {/* Top Skip bar */}
      <div className="relative mx-auto flex w-full max-w-4xl items-center justify-between">
        <span className="text-xs font-semibold tracking-wide text-ink-500 uppercase">
          Twiggy Genie
        </span>
        <button
          type="button"
          onClick={onComplete}
          className="rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-white/70 hover:text-ink-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
        >
          Skip intro
        </button>
      </div>

      {/* Central Welcome Stage */}
      <div className="relative mx-auto my-auto flex w-full max-w-3xl flex-col items-center py-6 text-center">
        {/* Growing seedling emblem + Sprout mascot */}
        <div className="animate-sprout-entrance relative mb-5">
          <div className="animate-seedling-grow mx-auto mb-2 inline-flex items-center gap-1.5 rounded-full border border-sprout-200 bg-white/90 px-3 py-1 text-xs font-semibold text-sprout-700 shadow-xs">
            <Sprout className="h-3.5 w-3.5 text-sprout-600" />
            <span>Sprout</span>
          </div>

          <div className="mx-auto h-32 w-32 overflow-hidden rounded-[2rem] border-2 border-white bg-sky-dome-50 shadow-elevated sm:h-36 sm:w-36">
            <img
              src={sproutMascot}
              alt="Sprout, your smart dining companion"
              className="animate-float-gentle h-full w-full object-cover"
            />
          </div>
        </div>

        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink-950 sm:text-4xl">
          Hello! I&apos;m Sprout.
        </h1>
        <p className="mt-1.5 text-base font-semibold text-sprout-700 sm:text-lg">
          Your Smart Dining Companion.
        </p>

        {/* Three Capabilities */}
        <div className="mt-7 grid w-full gap-3 text-left sm:grid-cols-3 sm:gap-4">
          {CAPABILITIES.map((cap, index) => {
            const Icon = cap.icon;
            const visible = visibleSteps >= index + 1;
            return (
              <div
                key={cap.title}
                className={`rounded-2xl border border-white/90 bg-white/85 p-4 shadow-card backdrop-blur-sm transition-all duration-500 ${
                  visible
                    ? "translate-y-0 opacity-100"
                    : "translate-y-3 opacity-0"
                }`}
              >
                <span
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${cap.accent}`}
                >
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <h2 className="mt-3 font-display text-sm font-bold text-ink-950">
                  {cap.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-500">
                  {cap.description}
                </p>
              </div>
            );
          })}
        </div>

        <p className="mt-7 text-sm font-medium text-ink-700 sm:text-base">
          Ready to find your perfect meal?
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onComplete}
            className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
          >
            Explore Twiggy Genie
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {!userInteracted && (
          <p className="mt-3 text-[11px] text-ink-400">
            Continuing automatically in a few seconds...
          </p>
        )}
      </div>

      <div className="h-4" aria-hidden="true" />
    </div>
  );
}
