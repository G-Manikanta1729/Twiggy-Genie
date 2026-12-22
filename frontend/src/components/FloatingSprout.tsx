import { Minus, Send, ShieldCheck, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import sproutMascot from "../assets/sprout-mascot.jpg";
import { useAuth } from "../context/useAuth";

export function FloatingSprout() {
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3 sm:right-6 sm:bottom-6">
      {/* Chat Panel */}
      {isOpen && (
        <section
          role="dialog"
          aria-label="Chat with Sprout"
          className="flex max-h-[75vh] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-3xl border border-surface-border bg-white shadow-elevated sm:w-96"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-surface-border bg-gradient-to-r from-sky-dome-50 via-white to-sprout-50 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-sky-dome-200 bg-sky-dome-50">
                <img
                  src={sproutMascot}
                  alt="Sprout"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="leading-tight">
                <div className="flex items-center gap-1.5">
                  <h2 className="font-display text-sm font-bold text-ink-950">
                    Sprout
                  </h2>
                  <span className="rounded-full bg-sky-dome-100 px-2 py-0.5 text-[10px] font-semibold text-sky-dome-600">
                    Preview
                  </span>
                </div>
                <p className="text-[11px] text-ink-500">
                  Your Smart Dining Companion
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Minimize Sprout chat"
                title="Minimize"
                className="rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900"
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Sprout chat"
                title="Close"
                className="rounded-lg p-1.5 text-ink-500 transition hover:bg-white hover:text-ink-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Body — Prepared for Feature 5 real Sprout agent */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-surface-canvas/60 p-4 text-sm">
            <div className="rounded-2xl rounded-tl-sm border border-surface-border bg-white p-3.5 shadow-xs">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-sprout-700">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Sprout Assistant Ready</span>
              </div>
              <p className="text-xs leading-relaxed text-ink-700">
                Hi{user ? ` ${user.name.split(" ")[0]}` : ""}! Once Twiggy
                Genie&apos;s restaurant catalogue and Groq tool-calling engine
                are connected, I&apos;ll search dishes, guard your{" "}
                <strong className="font-semibold text-ink-900">
                  {user ? user.diet : "diet"}
                </strong>{" "}
                &amp; allergen rules, manage your cart, and confirm orders here.
              </p>
            </div>

            <div className="rounded-2xl border border-sky-dome-200/70 bg-sky-dome-50/70 p-3 text-xs text-ink-700">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-dome-600" />
                <div>
                  {user ? (
                    <span>
                      Your active profile (<strong>{user.city}</strong>,{" "}
                      <strong>₹{user.budget}</strong> budget) is saved and
                      ready for Sprout.{" "}
                      <Link
                        to="/profile"
                        onClick={() => setIsOpen(false)}
                        className="font-semibold text-sprout-700 underline"
                      >
                        Review profile
                      </Link>
                    </span>
                  ) : (
                    <span>
                      <Link
                        to="/register"
                        onClick={() => setIsOpen(false)}
                        className="font-semibold text-sprout-700 underline"
                      >
                        Create a profile
                      </Link>{" "}
                      or{" "}
                      <Link
                        to="/login"
                        onClick={() => setIsOpen(false)}
                        className="font-semibold text-sprout-700 underline"
                      >
                        sign in
                      </Link>{" "}
                      to save your diet, allergen shields, and budget.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Input Bar (disabled honestly until backend Sprout agent is wired) */}
          <div className="border-t border-surface-border bg-white p-3">
            <div className="flex items-center gap-2 rounded-xl border border-surface-border bg-surface-canvas px-3 py-2">
              <input
                type="text"
                disabled
                aria-label="Sprout chat input (available after AI backend integration)"
                placeholder="Live chat activates when Sprout AI connects..."
                className="w-full bg-transparent text-xs text-ink-500 outline-none placeholder:text-ink-400"
              />
              <button
                type="button"
                disabled
                aria-label="Send message"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-400"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Single Floating Launcher */}
      <div className="group relative">
        <span
          role="tooltip"
          className="pointer-events-none absolute top-1/2 right-full mr-3 hidden -translate-y-1/2 whitespace-nowrap rounded-xl border border-surface-border bg-ink-950 px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-md transition group-hover:opacity-100 group-focus-within:opacity-100 sm:block"
        >
          Chat with Sprout
        </span>

        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label="Chat with Sprout"
          aria-expanded={isOpen}
          title="Chat with Sprout"
          className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-sky-dome-50 shadow-elevated ring-2 ring-sprout-500/35 transition duration-200 hover:-translate-y-0.5 hover:scale-105 hover:ring-sprout-500/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
        >
          <img
            src={sproutMascot}
            alt="Sprout assistant launcher"
            className="h-full w-full object-cover object-top"
          />
        </button>
      </div>
    </div>
  );
}
