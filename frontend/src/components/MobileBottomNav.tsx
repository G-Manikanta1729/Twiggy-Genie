import { Compass, Home, PackageCheck, Sparkles } from "lucide-react";
import { NavLink } from "react-router-dom";

const MOBILE_NAV_ITEMS = [
  { to: "/", label: "Home", Icon: Home, end: true },
  { to: "/restaurants", label: "Discover", Icon: Compass, end: false },
  { to: "/explore", label: "AI Hub", Icon: Sparkles, end: false },
  { to: "/orders", label: "Orders", Icon: PackageCheck, end: false },
];

export function MobileBottomNav() {
  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-surface-border bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {MOBILE_NAV_ITEMS.map(({ to, label, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-[11px] font-semibold transition ${
                isActive
                  ? "text-sprout-700"
                  : "text-ink-500 hover:text-ink-900"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-full transition ${
                    isActive ? "bg-sprout-100 text-sprout-700" : ""
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
