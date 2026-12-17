"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "grid" },
  { href: "/calendar", label: "Calendar", icon: "calendar" },
  { href: "/bookings", label: "Bookings", icon: "book" },
  { href: "/customers", label: "Customers", icon: "users" },
  { href: "/payments", label: "Payments", icon: "card" },
  { href: "/contracts", label: "Contracts", icon: "doc" },
  { href: "/communications", label: "Communications", icon: "mail" },
  { href: "/reports", label: "Reports", icon: "chart" },
  { href: "/settings", label: "Settings", icon: "gear" },
];

function Icon({ name, className }: { name: string; className?: string }) {
  const common = {
    className: cn("h-4 w-4 shrink-0", className),
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    viewBox: "0 0 24 24",
  };
  switch (name) {
    case "grid":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M8 3v4M16 3v4M3 11h18" />
        </svg>
      );
    case "book":
      return (
        <svg {...common}>
          <path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 0-2 2z" />
          <path d="M8 7h7" />
        </svg>
      );
    case "users":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 11a3 3 0 1 0 0-6M18 20a5 5 0 0 0-3-4.5" />
        </svg>
      );
    case "card":
      return (
        <svg {...common}>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="M2.5 10h19M6 15h4" />
        </svg>
      );
    case "doc":
      return (
        <svg {...common}>
          <path d="M6 2.5h8l4 4V21.5H6z" />
          <path d="M14 2.5v4h4M9 12h6M9 16h6" />
        </svg>
      );
    case "mail":
      return (
        <svg {...common}>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
      );
    case "chart":
      return (
        <svg {...common}>
          <path d="M4 20V4M4 20h16" />
          <path d="M8 16v-5M12 16V8M16 16v-3" />
        </svg>
      );
    case "gear":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Sidebar({
  orgName,
  user,
}: {
  orgName: string;
  user: { name: string; email: string; role: string };
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const links = NAV.map((item) => {
    const active = pathname === item.href || pathname.startsWith(item.href + "/");
    return (
      <a
        key={item.href}
        href={item.href}
        onClick={() => setOpen(false)}
        className={cn(
          "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition",
          active ? "bg-white/10 font-medium text-white" : "text-slate-300 hover:bg-white/5 hover:text-white",
        )}
      >
        <Icon name={item.icon} />
        {item.label}
      </a>
    );
  });

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        className="no-print fixed left-3 top-3 z-40 rounded-lg border border-ink-200 bg-white p-2 text-ink-700 shadow-sm lg:hidden"
        aria-label="Toggle menu"
      >
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
          <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
        </svg>
      </button>

      <aside
        className={cn(
          "no-print fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-ink-900 px-3 py-4 transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <a href="/dashboard" className="mb-6 flex items-center gap-2.5 px-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500 text-sm font-bold text-white">V</span>
          <span>
            <span className="block text-sm font-semibold leading-tight text-white">VenueFlow</span>
            <span className="block text-[11px] leading-snug text-slate-400">{orgName}</span>
          </span>
        </a>

        <nav className="flex flex-1 flex-col gap-0.5">{links}</nav>

        <div className="mt-4 border-t border-white/10 pt-3">
          <div className="flex items-center gap-2 px-2 py-1">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[11px] font-semibold text-white">
              {user.name.split(" ").map((p) => p[0]).join("").slice(0, 2)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-white">{user.name}</span>
              <span className="block text-[11px] capitalize text-slate-400">{user.role}</span>
            </span>
          </div>
          <form action="/api/logout" method="post">
            <button className="mt-1 w-full rounded-lg px-3 py-1.5 text-left text-xs text-slate-400 hover:bg-white/5 hover:text-white">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      {open ? (
        <div className="fixed inset-0 z-20 bg-ink-900/40 lg:hidden" onClick={() => setOpen(false)} />
      ) : null}
    </>
  );
}
