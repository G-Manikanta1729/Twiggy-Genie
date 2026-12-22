import { LogOut, Menu, ShoppingBag, User, X } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { BrandLockup } from "./SproutMark";

export function Navbar() {
  const { user, logout } = useAuth();
  const { cart, openDrawer } = useCart();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  async function handleLogout() {
    await logout();
    setMobileOpen(false);
    navigate("/login");
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition ${
      isActive
        ? "bg-sprout-50 text-sprout-700"
        : "text-ink-700 hover:bg-white/70 hover:text-ink-950"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-surface-border/80 sprout-glass">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          to="/"
          className="rounded-xl transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
        >
          <BrandLockup />
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-2 md:flex" aria-label="Main navigation">
          <NavLink to="/" end className={navLinkClass}>
            Overview
          </NavLink>
          <NavLink to="/restaurants" className={navLinkClass}>
            Restaurants
          </NavLink>
          {user ? (
            <>
              <NavLink to="/orders" className={navLinkClass}>
                Orders
              </NavLink>
              <NavLink to="/profile" className={navLinkClass}>
                Profile & Preferences
              </NavLink>
              <button
                type="button"
                onClick={openDrawer}
                aria-label="Open cart"
                className="relative inline-flex items-center gap-1.5 rounded-xl border border-surface-border bg-white px-3 py-2 text-sm font-semibold text-ink-900 transition hover:border-sprout-300"
              >
                <ShoppingBag className="h-4 w-4 text-sprout-600" />
                <span>Cart</span>
                {cart && cart.itemCount > 0 && (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-sprout-600 px-1.5 text-[11px] font-bold text-white">
                    {cart.itemCount}
                  </span>
                )}
              </button>
              <div className="mx-1 h-5 w-px bg-surface-border" />
              <div className="flex items-center gap-2.5 rounded-full border border-surface-border bg-white py-1 pr-3 pl-1.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-sprout-100 text-xs font-bold text-sprout-800">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="max-w-[120px] truncate text-sm font-semibold text-ink-900">
                  {user.name}
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-border bg-white px-3 py-2 text-sm font-medium text-ink-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" className={navLinkClass}>
                Sign in
              </NavLink>
              <Link
                to="/register"
                className="inline-flex items-center rounded-xl bg-sprout-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
              >
                Get started
              </Link>
            </>
          )}
        </nav>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-surface-border bg-white text-ink-700 md:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="border-t border-surface-border bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1.5">
            <NavLink
              to="/"
              end
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              Overview
            </NavLink>
            <NavLink
              to="/restaurants"
              className={navLinkClass}
              onClick={() => setMobileOpen(false)}
            >
              Restaurants
            </NavLink>
            {user ? (
              <>
                <NavLink
                  to="/orders"
                  className={navLinkClass}
                  onClick={() => setMobileOpen(false)}
                >
                  Orders
                </NavLink>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    openDrawer();
                  }}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-700 hover:bg-surface-canvas"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShoppingBag className="h-4 w-4 text-sprout-600" />
                    Cart
                  </span>
                  {cart && cart.itemCount > 0 && (
                    <span className="rounded-full bg-sprout-600 px-2 py-0.5 text-xs font-bold text-white">
                      {cart.itemCount}
                    </span>
                  )}
                </button>
                <NavLink
                  to="/profile"
                  className={navLinkClass}
                  onClick={() => setMobileOpen(false)}
                >
                  <span className="inline-flex items-center gap-2">
                    <User className="h-4 w-4" />
                    Profile & Preferences
                  </span>
                </NavLink>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-1 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left text-sm font-medium text-rose-700"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out ({user.name})
                </button>
              </>
            ) : (
              <>
                <NavLink
                  to="/login"
                  className={navLinkClass}
                  onClick={() => setMobileOpen(false)}
                >
                  Sign in
                </NavLink>
                <Link
                  to="/register"
                  onClick={() => setMobileOpen(false)}
                  className="mt-1 rounded-xl bg-sprout-600 px-4 py-2.5 text-center text-sm font-semibold text-white"
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
