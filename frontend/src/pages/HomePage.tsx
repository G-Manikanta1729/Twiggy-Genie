import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ContextualRecommendations } from "../components/ContextualRecommendations";
import { DietaryDemoSection } from "../components/DietaryDemoSection";
import { FeatureExperienceCenter } from "../components/FeatureExperienceCenter";
import { TwiggyLogoMark } from "../components/SproutMark";
import { useAuth } from "../context/useAuth";
import { DIET_OPTIONS } from "../types/auth";

export function HomePage() {
  const { user, addresses } = useAuth();
  const dietLabel =
    DIET_OPTIONS.find((item) => item.value === user?.diet)?.label ?? user?.diet;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
      {/* Personal Dining Dashboard */}
      <section
        aria-label="Personal dining dashboard"
        className="mb-10 rounded-3xl border border-surface-border bg-white/95 p-5 shadow-card sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 sm:text-3xl">
              {user
                ? `Welcome back, ${user.name}!`
                : "Welcome to Twiggy Genie!"}
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              Your dining experience, all in one place.
            </p>
          </div>

          {user ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-sprout-200 bg-sprout-50 px-3 py-1 font-semibold text-sprout-800">
                {dietLabel}
              </span>
              <span className="rounded-full border border-surface-border bg-surface-canvas px-3 py-1 font-semibold text-ink-700">
                {user.city}
              </span>
              <span className="rounded-full border border-surface-border bg-surface-canvas px-3 py-1 font-semibold text-ink-700">
                ₹{user.budget.toLocaleString("en-IN")} budget
              </span>
              <Link
                to="/profile"
                className="font-semibold text-sprout-700 hover:underline"
              >
                Manage Profile
              </Link>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="rounded-xl border border-surface-border bg-white px-4 py-2 text-xs font-semibold text-ink-800 transition hover:border-sprout-300"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="rounded-xl bg-sprout-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sprout-700"
              >
                Create Account
              </Link>
            </div>
          )}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            to="/orders"
            className="group flex h-full flex-col justify-between rounded-2xl border border-surface-border bg-surface-canvas/70 p-4 transition hover:-translate-y-0.5 hover:border-sprout-300 hover:bg-white hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
          >
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-sprout-100 text-sprout-700">
                <PackageCheck className="h-5 w-5" />
              </span>
              <h3 className="mt-3 font-display text-base font-bold text-ink-950 group-hover:text-sprout-700">
                My Orders
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">
                Track your orders and view order history.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sprout-700">
              Open Orders <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>

          <Link
            to="/passport"
            className="group flex h-full flex-col justify-between rounded-2xl border border-surface-border bg-surface-canvas/70 p-4 transition hover:-translate-y-0.5 hover:border-sprout-300 hover:bg-white hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
          >
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-sky-dome-50 text-sky-dome-600">
                <BookOpen className="h-5 w-5" />
              </span>
              <h3 className="mt-3 font-display text-base font-bold text-ink-950 group-hover:text-sprout-700">
                Food Passport
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">
                Explore your dining journey and achievements.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sprout-700">
              View Passport <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>

          <Link
            to="/restaurants?group=start"
            className="group flex h-full flex-col justify-between rounded-2xl border border-surface-border bg-surface-canvas/70 p-4 transition hover:-translate-y-0.5 hover:border-sprout-300 hover:bg-white hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
          >
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <Users className="h-5 w-5" />
              </span>
              <h3 className="mt-3 font-display text-base font-bold text-ink-950 group-hover:text-sprout-700">
                Group Dining
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">
                Order together and discover food with friends.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sprout-700">
              Pick Restaurant <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>

          <Link
            to="/profile"
            className="group flex h-full flex-col justify-between rounded-2xl border border-surface-border bg-surface-canvas/70 p-4 transition hover:-translate-y-0.5 hover:border-sprout-300 hover:bg-white hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
          >
            <div>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <UserRound className="h-5 w-5" />
              </span>
              <h3 className="mt-3 font-display text-base font-bold text-ink-950 group-hover:text-sprout-700">
                My Account
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">
                Manage your profile, preferences and delivery details.
              </p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sprout-700">
              Account Settings <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </Link>
        </div>
      </section>

      {/* Hero Section */}
      <section className="grid items-center gap-10 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-dome-200 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-ink-700 shadow-xs">
            <Sparkles className="h-3.5 w-3.5 text-sky-dome-500" />
            <span>Twiggy Genie · Smart Food Ordering</span>
          </div>

          <h1 className="font-display text-4xl font-extrabold tracking-tight text-ink-950 sm:text-5xl lg:leading-[1.1]">
            Food ordering that{" "}
            <span className="bg-gradient-to-r from-sprout-600 to-sky-dome-600 bg-clip-text text-transparent">
              actually respects
            </span>{" "}
            your plate.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-ink-500 sm:text-lg">
            Powered by{" "}
            <strong className="font-semibold text-ink-900">Twiggy Genie</strong>{" "}
            and <strong className="font-semibold text-sprout-700">Sprout</strong>
            , your smart dining companion. Set your diet, allergens, city, and
            budget once — every search, cart item, and order stays strictly
            enforced by our backend.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {user ? (
              <>
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700"
                >
                  Manage Profile & Preferences
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Signed in as {user.name}
                </span>
              </>
            ) : (
              <>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-sprout-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700"
                >
                  Get started
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-surface-border bg-white px-5 py-3 text-sm font-semibold text-ink-900 transition hover:border-sprout-300 hover:bg-sprout-50/40"
                >
                  Sign in
                </Link>
              </>
            )}
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-surface-border pt-6">
            <div>
              <p className="font-display text-lg font-bold text-ink-950">4</p>
              <p className="text-xs text-ink-500">Strict Diet Modes</p>
            </div>
            <div>
              <p className="font-display text-lg font-bold text-ink-950">6</p>
              <p className="text-xs text-ink-500">Supported Cities</p>
            </div>
            <div>
              <p className="font-display text-lg font-bold text-ink-950">
                100%
              </p>
              <p className="text-xs text-ink-500">Server-Enforced Safety</p>
            </div>
          </div>
        </div>

        {/* Twiggy Genie Dining Profile / Guardrails Card (no mascot duplication) */}
        <div className="lg:col-span-5">
          <div className="mx-auto max-w-md rounded-[2rem] border border-surface-border bg-white p-6 shadow-elevated sm:p-7">
            <div className="flex items-center justify-between gap-3 border-b border-surface-border pb-4">
              <div className="flex items-center gap-3">
                <TwiggyLogoMark size="md" />
                <div>
                  <p className="font-display text-sm font-bold text-ink-950">
                    Twiggy Genie Guardrails
                  </p>
                  <p className="text-xs text-ink-500">
                    Deterministic plate protection
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-sprout-50 px-2.5 py-1 text-[11px] font-semibold text-sprout-700 ring-1 ring-sprout-200">
                <span className="h-1.5 w-1.5 rounded-full bg-sprout-500" />
                {user ? "Active" : "Ready"}
              </span>
            </div>

            {user ? (
              <div className="mt-5 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    Diet Mode
                  </span>
                  <span className="mt-1 block font-display text-sm font-bold text-ink-950">
                    {dietLabel}
                  </span>
                </div>
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    City
                  </span>
                  <span className="mt-1 block font-display text-sm font-bold text-ink-950">
                    {user.city}
                  </span>
                </div>
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    Default Budget
                  </span>
                  <span className="mt-1 block font-display text-sm font-bold text-ink-950">
                    ₹{user.budget.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                    Allergen Shield
                  </span>
                  <span className="mt-1 block font-display text-sm font-bold text-ink-950">
                    {user.allergens.length === 0
                      ? "None"
                      : `${user.allergens.length} blocked`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <p className="text-xs font-semibold text-ink-900">
                    1. Dietary &amp; Jain Compliance
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Choose Vegetarian, Jain, Eggetarian, or Non-Veg once.
                  </p>
                </div>
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <p className="text-xs font-semibold text-ink-900">
                    2. Zero-Trust Allergen Filtering
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Peanuts, dairy, shellfish, gluten &amp; more blocked on the
                    server.
                  </p>
                </div>
                <div className="rounded-2xl border border-surface-border bg-surface-canvas p-3.5">
                  <p className="text-xs font-semibold text-ink-900">
                    3. Budget &amp; Explicit Confirmation
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Every order requires a verified preview before placement.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Innovative Feature: "One Dish. Different Needs." */}
      <DietaryDemoSection />

      {/* Feature Experience Center: Real Browser Demos */}
      <FeatureExperienceCenter />

      {/* Bonus 4: Time & Weather-Aware Safe Picks */}
      <ContextualRecommendations />

      {/* Signed-in Active Guardrail Summary */}
      {user && (
        <section className="mt-10 rounded-3xl border border-surface-border bg-white p-6 shadow-card sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-ink-950">
                Your Active Dining Profile
              </h2>
              <p className="mt-1 text-sm text-ink-500">
                Synced directly from Neon PostgreSQL and enforced on every
                authenticated API call.
              </p>
            </div>
            <Link
              to="/profile"
              className="rounded-xl border border-surface-border px-4 py-2 text-sm font-semibold text-sprout-700 transition hover:bg-sprout-50"
            >
              Edit preferences
            </Link>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <UtensilsCrossed className="h-5 w-5 text-sprout-600" />
              <p className="mt-3 text-xs font-medium text-ink-400">
                Dietary Mode
              </p>
              <p className="mt-0.5 font-display text-base font-bold text-ink-950">
                {dietLabel}
              </p>
            </div>
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <ShieldCheck className="h-5 w-5 text-amber-600" />
              <p className="mt-3 text-xs font-medium text-ink-400">
                Allergen Shields
              </p>
              <p className="mt-0.5 font-display text-base font-bold text-ink-950">
                {user.allergens.length > 0
                  ? user.allergens.map((a) => a.replace("_", " ")).join(", ")
                  : "None configured"}
              </p>
            </div>
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <Wallet className="h-5 w-5 text-sky-dome-600" />
              <p className="mt-3 text-xs font-medium text-ink-400">
                Default Budget
              </p>
              <p className="mt-0.5 font-display text-base font-bold text-ink-950">
                ₹{user.budget.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="rounded-2xl border border-surface-border bg-surface-canvas p-4">
              <MapPin className="h-5 w-5 text-emerald-600" />
              <p className="mt-3 text-xs font-medium text-ink-400">
                Saved Addresses
              </p>
              <p className="mt-0.5 font-display text-base font-bold text-ink-950">
                {addresses.length} in profile
              </p>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
