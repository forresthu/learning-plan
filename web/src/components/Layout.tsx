import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { useUser } from "../lib/auth";
import Avatar from "./Avatar";
import NavIcon, { type NavIconName } from "./NavIcon";

const tabs: { to: string; label: string; icon: NavIconName }[] = [
  { to: "/today", label: "Today", icon: "today" },
  { to: "/calendar", label: "Calendar", icon: "calendar" },
  { to: "/subjects", label: "Subjects", icon: "subjects" },
  { to: "/search", label: "Search", icon: "search" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

function navClass({ isActive }: { isActive: boolean }) {
  return [
    "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
    "max-md:flex-1 max-md:flex-col max-md:gap-0.5 max-md:px-1 max-md:py-1.5 max-md:text-[11px]",
    isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100",
  ].join(" ");
}

/** "/" anywhere (outside a text field or dialog) jumps to Search. */
function useSearchShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      e.preventDefault();
      navigate("/search");
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

export default function Layout() {
  const user = useUser();
  const online = useOnline();
  useSearchShortcut();
  // The page's own title is written for search results; inside the app the name is enough.
  useEffect(() => {
    const title = document.title;
    document.title = "Learning Plan";
    return () => {
      document.title = title;
    };
  }, []);
  return (
    <div className="flex h-full flex-col md:flex-row">
      {/* Sidebar (desktop) / bottom tab bar (mobile) */}
      <nav
        className="order-last flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]
                   md:order-first md:w-56 md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-3"
      >
        <div className="mb-4 hidden items-center gap-2 px-3 pt-2 md:flex">
          <img src="/icon.svg" alt="" className="h-7 w-7" />
          <span className="font-semibold">Learning Plan</span>
        </div>
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} className={navClass}>
            {({ isActive }) => (
              <>
                <NavIcon name={t.icon} active={isActive} />
                {t.label}
              </>
            )}
          </NavLink>
        ))}
        <NavLink
          to="/settings"
          className="mt-auto hidden items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 md:flex"
        >
          <Avatar user={user} size={28} />
          <span className="truncate">{user.name ?? user.email}</span>
        </NavLink>
      </nav>

      <main className="flex-1 overflow-y-auto">
        {!online && (
          <div role="status" className="sticky top-0 z-10 bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
            You're offline. Showing what was saved on this device; changes need a connection.
          </div>
        )}
        <div className="mx-auto max-w-3xl p-4 md:p-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
