import {
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Wallet,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Alert } from "../components/Alert";
import {
  AllergenSelector,
  CitySelect,
  DietSelector,
} from "../components/PreferenceSelectors";
import { BrandLockup } from "../components/SproutMark";
import { useAuth } from "../context/useAuth";
import { ApiError } from "../lib/api";
import type { DietType } from "../types/auth";

function getPasswordStrength(password: string): {
  score: number;
  label: string;
  color: string;
} {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;

  if (password.length === 0) return { score: 0, label: "", color: "bg-slate-200" };
  if (score <= 1) return { score: 1, label: "Weak", color: "bg-rose-500" };
  if (score === 2) return { score: 2, label: "Fair", color: "bg-amber-500" };
  if (score === 3) return { score: 3, label: "Good", color: "bg-sky-dome-500" };
  return { score: 4, label: "Strong", color: "bg-sprout-600" };
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("500");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const strength = getPasswordStrength(password);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const parsedBudget = Number(budget);

    if (trimmedName.length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (!Number.isInteger(parsedBudget) || parsedBudget < 50 || parsedBudget > 50000) {
      setError("Budget must be a whole number between ₹50 and ₹50,000.");
      return;
    }

    setSubmitting(true);
    try {
      await register({
        name: trimmedName,
        email: trimmedEmail,
        password,
        city,
        diet,
        allergens,
        budget: parsedBudget,
      });
      navigate("/profile", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to create your account. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
      <div className="grid overflow-hidden rounded-[2rem] border border-surface-border bg-white shadow-elevated lg:grid-cols-12">
        {/* Left Brand Panel */}
        <div className="hidden flex-col justify-between bg-gradient-to-br from-sky-dome-100 via-sky-dome-50 to-sprout-50 p-10 lg:col-span-4 lg:flex">
          <BrandLockup />

          <div className="space-y-4">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sprout-200 bg-white/85 px-3 py-1 text-xs font-semibold text-sprout-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Personalized Guardrails</span>
            </div>
            <h2 className="font-display text-2xl font-extrabold leading-snug text-ink-950">
              Set your dining rules in 30 seconds
            </h2>
            <p className="text-sm leading-relaxed text-ink-500">
              Your diet, allergens, city, and budget are stored safely in
              PostgreSQL and enforced deterministically by our backend.
            </p>
          </div>

          <ul className="space-y-2.5 text-xs font-medium text-ink-700">
            <li className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-sprout-500" />
              Passwords hashed with bcrypt (12 rounds)
            </li>
            <li className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-sky-dome-500" />
              Strict isolation per authenticated user
            </li>
            <li className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Edit preferences anytime from your profile
            </li>
          </ul>
        </div>

        {/* Right Form Panel */}
        <div className="p-6 sm:p-10 lg:col-span-8">
          <div className="mb-6">
            <div className="mb-3 lg:hidden">
              <BrandLockup compact />
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 sm:text-3xl">
              Create your Twiggy Genie account
            </h1>
            <p className="mt-1 text-sm text-ink-500">
              Tell us how you like to eat so every meal matches your needs.
            </p>
          </div>

          {error && (
            <div className="mb-5">
              <Alert
                variant="error"
                message={error}
                onDismiss={() => setError(null)}
              />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6" noValidate>
            {/* Account Details */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-name"
                  className="mb-1.5 block text-sm font-medium text-ink-900"
                >
                  Full name
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-4 pl-10 text-sm text-ink-950 outline-none placeholder:text-ink-400 focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="mb-1.5 block text-sm font-medium text-ink-900"
                >
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="aarav@example.com"
                    className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-4 pl-10 text-sm text-ink-950 outline-none placeholder:text-ink-400 focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
                  />
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="reg-password"
                className="mb-1.5 block text-sm font-medium text-ink-900"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-11 pl-10 text-sm text-ink-950 outline-none placeholder:text-ink-400 focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-ink-400 hover:text-ink-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {password.length > 0 && (
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex flex-1 gap-1">
                    {[1, 2, 3, 4].map((step) => (
                      <span
                        key={step}
                        className={`h-1.5 flex-1 rounded-full transition ${
                          strength.score >= step ? strength.color : "bg-slate-200"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-medium text-ink-500">
                    {strength.label}
                  </span>
                </div>
              )}
            </div>

            {/* City & Budget */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-city"
                  className="mb-1.5 block text-sm font-medium text-ink-900"
                >
                  Preferred city
                </label>
                <CitySelect id="reg-city" value={city} onChange={setCity} />
              </div>

              <div>
                <label
                  htmlFor="reg-budget"
                  className="mb-1.5 block text-sm font-medium text-ink-900"
                >
                  Default meal budget (₹)
                </label>
                <div className="relative">
                  <Wallet className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
                  <input
                    id="reg-budget"
                    type="number"
                    min={50}
                    max={50000}
                    step={50}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-4 pl-10 text-sm font-medium text-ink-950 outline-none focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
                  />
                </div>
              </div>
            </div>

            {/* Dietary Preference */}
            <div>
              <span className="mb-2 block text-sm font-medium text-ink-900">
                Dietary preference
              </span>
              <DietSelector value={diet} onChange={setDiet} />
            </div>

            {/* Allergens */}
            <div>
              <span className="mb-2 block text-sm font-medium text-ink-900">
                Allergens to strictly avoid
              </span>
              <AllergenSelector selected={allergens} onChange={setAllergens} />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sprout-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700 disabled:opacity-65"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating your account...
                </>
              ) : (
                "Create account & save preferences"
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-ink-500">
            Already have an account?{" "}
            <Link
              to="/login"
              className="font-semibold text-sprout-700 transition hover:text-sprout-800 hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
