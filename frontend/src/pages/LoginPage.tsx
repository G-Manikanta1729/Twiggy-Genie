import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Alert } from "../components/Alert";
import { BrandLockup } from "../components/SproutMark";
import { useAuth } from "../context/useAuth";
import { ApiError } from "../lib/api";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo =
    (location.state as { from?: string } | null)?.from ?? "/profile";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(
          "Unable to reach the server. Please make sure the backend is running.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-5xl items-center px-4 py-10 sm:px-6">
      <div className="grid w-full overflow-hidden rounded-[2rem] border border-surface-border bg-white shadow-elevated lg:grid-cols-12">
        {/* Left Twiggy Genie Brand Panel */}
        <div className="relative hidden flex-col justify-between bg-gradient-to-br from-sky-dome-100 via-sky-dome-50 to-sprout-50 p-10 lg:col-span-5 lg:flex">
          <BrandLockup />

          <div className="space-y-4">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sprout-200 bg-white/85 px-3 py-1 text-xs font-semibold text-sprout-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Protected Dining Profile</span>
            </div>
            <h2 className="font-display text-2xl font-extrabold leading-snug text-ink-950">
              Welcome back to Twiggy Genie.
            </h2>
            <p className="text-sm leading-relaxed text-ink-500">
              Sign in to access your saved dietary preferences, allergen shields,
              budget settings, and delivery addresses.
            </p>
          </div>

          <ul className="space-y-2.5 text-xs font-medium text-ink-700">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-sprout-600" />
              JWT sessions with server-side revocation
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-sprout-600" />
              Strict per-user cart &amp; address isolation
            </li>
          </ul>
        </div>

        {/* Form Panel */}
        <div className="p-6 sm:p-10 lg:col-span-7 lg:p-12">
          <div className="mb-7">
            <div className="mb-4 lg:hidden">
              <BrandLockup compact />
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink-950 sm:text-3xl">
              Sign in to Twiggy Genie
            </h1>
            <p className="mt-1.5 text-sm text-ink-500">
              Access your profile, preferences, and saved delivery addresses.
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

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="mb-1.5 block text-sm font-medium text-ink-900"
              >
                Email address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-4 pl-10 text-sm text-ink-950 transition outline-none placeholder:text-ink-400 focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-sm font-medium text-ink-900"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-surface-border bg-white py-2.5 pr-11 pl-10 text-sm text-ink-950 transition outline-none placeholder:text-ink-400 focus:border-sprout-500 focus:ring-2 focus:ring-sprout-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-ink-400 transition hover:text-ink-700"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sprout-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700 disabled:opacity-65"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                "Sign in"
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-500">
            New to Twiggy Genie?{" "}
            <Link
              to="/register"
              className="font-semibold text-sprout-700 transition hover:text-sprout-800 hover:underline"
            >
              Create your account
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
