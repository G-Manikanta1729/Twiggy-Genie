import {
  BookOpen,
  ChevronDown,
  Heart,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  PiggyBank,
  Search,
  ShoppingBag,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { useCart } from "../context/useCart";
import { useTheme } from "../context/ThemeContext";
import { NotificationCenter } from "./NotificationCenter";
import { BrandLockup } from "./SproutMark";

export function Navbar() {
  const { user, logout } = useAuth();
  const { cart, openDrawer } = useCart();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const isGroupNavActive =
    location.pathname === "/restaurants" &&
    new URLSearchParams(location.search).get("group") === "start";

  useEffect(() => {
    if (!dropdownOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [dropdownOpen]);

  async function handleLogout() {
    setDropdownOpen(false);
    setMobileOpen(false);
    await logout();
    navigate("/login");
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600 lg:px-3 ${
      isActive
        ? "bg-sprout-50 text-sprout-700 font-semibold"
        : "text-ink-700 hover:bg-white/70 hover:text-ink-950"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-surface-border/80 sprout-glass">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
        {/* LEFT: Brand */}
        <Link
          to="/"
          className="shrink-0 rounded-xl transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
        >
          <BrandLockup />
        </Link>

        {/* CENTER: Compact Desktop Navigation */}
        <nav
          className="hidden items-center gap-1 md:flex"
          aria-label="Main navigation"
        >
          <NavLink to="/" end className={navLinkClass}>
            Home
          </NavLink>
          <NavLink
            to="/restaurants"
            className={({ isActive }) =>
              navLinkClass({ isActive: isActive && !isGroupNavActive })
            }
          >
            Discover
          </NavLink>
          <NavLink to="/explore" className={navLinkClass}>
            AI Hub
          </NavLink>
          <Link
            to="/restaurants?group=start"
            className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600 lg:px-3 ${
              isGroupNavActive || location.pathname.startsWith("/group/")
                ? "bg-sprout-50 font-semibold text-sprout-700"
                : "text-ink-700 hover:bg-white/70 hover:text-ink-950"
            }`}
          >
            Group Dining
          </Link>
        </nav>

        {/* RIGHT: Search, Theme, Notifications, Cart, User Dropdown / Guest Auth */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link
            to="/restaurants"
            aria-label="Search restaurants"
            title="Discover & search restaurants"
            className="hidden h-9 w-9 items-center justify-center rounded-xl border border-surface-border bg-white text-ink-700 transition hover:border-sprout-300 hover:text-sprout-700 lg:inline-flex"
          >
            <Search className="h-4 w-4" />
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            aria-pressed={theme === "dark"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-surface-border bg-white text-ink-700 transition hover:border-sprout-300 hover:text-sprout-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <NotificationCenter />

          {user && (
            <button
              type="button"
              onClick={openDrawer}
              aria-label="Open cart"
              className="relative inline-flex h-9 items-center gap-1.5 rounded-xl border border-surface-border bg-white px-2.5 text-sm font-semibold text-ink-900 transition hover:border-sprout-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600 sm:px-3"
            >
              <ShoppingBag className="h-4 w-4 text-sprout-600" />
              <span className="hidden lg:inline">Cart</span>
              {cart && cart.itemCount > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-sprout-600 px-1.5 text-[11px] font-bold text-white">
                  {cart.itemCount}
                </span>
              )}
            </button>
          )}

          {/* Desktop User Profile Dropdown or Guest Buttons */}
          {user ? (
            <div ref={dropdownRef} className="relative hidden md:block">
              <button
                type="button"
                onClick={() => setDropdownOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={dropdownOpen}
                aria-label="Account menu"
                className="inline-flex h-9 items-center gap-2 rounded-full border border-surface-border bg-white py-1 pr-2.5 pl-1.5 text-sm font-semibold text-ink-900 transition hover:border-sprout-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sprout-100 text-xs font-bold text-sprout-800">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden max-w-[110px] truncate lg:inline">
                  {user.name}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-ink-500 transition-transform ${
                    dropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {dropdownOpen && (
                <div
                  role="menu"
                  aria-label="User profile menu"
                  className="absolute right-0 mt-2 w-64 origin-top-right rounded-2xl border border-surface-border bg-white p-2 shadow-elevated"
                >
                  <div className="border-b border-surface-border px-3 py-2.5">
                    <p className="truncate font-display text-sm font-bold text-ink-950">
                      {user.name}
                    </p>
                    <p className="truncate text-xs text-ink-500">{user.email}</p>
                  </div>

                  <div className="py-1.5">
                    <Link
                      role="menuitem"
                      to="/profile"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-ink-800 transition hover:bg-sprout-50 hover:text-sprout-800"
                    >
                      <UserRound className="h-4 w-4 text-sprout-600" />
                      <span>Profile &amp; Preferences</span>
                    </Link>
                    <Link
                      role="menuitem"
                      to="/passport"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-ink-800 transition hover:bg-sprout-50 hover:text-sprout-800"
                    >
                      <BookOpen className="h-4 w-4 text-sprout-600" />
                      <span>Food Passport</span>
                    </Link>
                    <Link
                      role="menuitem"
                      to="/orders"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-ink-800 transition hover:bg-sprout-50 hover:text-sprout-800"
                    >
                      <PackageCheck className="h-4 w-4 text-sprout-600" />
                      <span>My Orders</span>
                    </Link>
                    <Link
                      role="menuitem"
                      to="/favorites"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-ink-800 transition hover:bg-sprout-50 hover:text-sprout-800"
                    >
                      <Heart className="h-4 w-4 text-rose-500" />
                      <span>Favorites &amp; Alerts</span>
                    </Link>
                    <Link
                      role="menuitem"
                      to="/savings"
                      onClick={() => setDropdownOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-ink-800 transition hover:bg-sprout-50 hover:text-sprout-800"
                    >
                      <PiggyBank className="h-4 w-4 text-sprout-600" />
                      <span>Dining Savings</span>
                    </Link>
                  </div>

                  <div className="border-t border-surface-border pt-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLogout()}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-rose-700 transition hover:bg-rose-50"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden items-center gap-2 md:flex">
              <NavLink to="/login" className={navLinkClass}>
                Sign in
              </NavLink>
              <Link
                to="/register"
                className="inline-flex h-9 items-center rounded-xl bg-sprout-600 px-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sprout-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sprout-600"
              >
                Get started
              </Link>
            </div>
          )}

          {/* Mobile secondary menu toggle (Passport, Group Dining, Account, Auth) */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle account and more menu"
            aria-expanded={mobileOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-surface-border bg-white text-ink-700 md:hidden"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Menu className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Drawer for Account / Passport / Group Dining */}
      {mobileOpen && (
        <div className="border-t border-surface-border bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {user && (
              <div className="mb-1 rounded-xl bg-surface-canvas px-3 py-2">
                <p className="text-sm font-bold text-ink-950">{user.name}</p>
                <p className="text-xs text-ink-500">{user.email}</p>
              </div>
            )}
            <Link
              to="/restaurants?group=start"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg px-3 py-2 text-sm font-medium text-ink-700 hover:bg-surface-canvas"
            >
              Group Dining
            </Link>
            {user ? (
              <>
                <Link
                  to="/passport"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-ink-700 hover:bg-surface-canvas"
                >
                  Food Passport
                </Link>
                <Link
                  to="/favorites"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-ink-700 hover:bg-surface-canvas"
                >
                  Favorites &amp; Alerts
                </Link>
                <Link
                  to="/savings"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-ink-700 hover:bg-surface-canvas"
                >
                  Dining Savings
                </Link>
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-ink-700 hover:bg-surface-canvas"
                >
                  Profile &amp; Preferences
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="mt-1 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left text-sm font-medium text-rose-700"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-ink-700 hover:bg-surface-canvas"
                >
                  Sign in
                </Link>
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
