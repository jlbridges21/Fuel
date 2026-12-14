"use client";
import {
  BarChart3,
  Bell,
  CreditCard,
  FileText,
  Filter,
  Gauge,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Moon,
  Repeat,
  Search,
  Send,
  Settings,
  Sun,
  TrendingUp,
  Users,
  Wallet,
  Workflow,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { applyTheme } from "@/components/providers";
import { Input, Select, cn } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import { supabaseBrowser } from "@/lib/supabase/client";
import { OpsProvider, useOps, type OpsRole, type RangePreset } from "./context";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Users;
  ownerOnly?: boolean;
}

/** Links are host-relative: on admin.pointandeat.com "/users" is served from /ops/users. */
export const NAV: Array<{ section: string; items: NavItem[] }> = [
  {
    section: "Analytics",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/funnel", label: "Funnel", icon: Filter },
      { href: "/retention", label: "Retention", icon: Repeat },
      { href: "/revenue", label: "Revenue", icon: TrendingUp },
      { href: "/unit-economics", label: "Unit economics", icon: Gauge },
      { href: "/attribution", label: "Attribution", icon: BarChart3 },
    ],
  },
  {
    section: "Customers",
    items: [
      { href: "/users", label: "Users", icon: Users },
      { href: "/segments", label: "Segments", icon: Filter },
      { href: "/billing", label: "Billing", icon: CreditCard },
      { href: "/support", label: "Support", icon: LifeBuoy },
    ],
  },
  {
    section: "Messaging",
    items: [
      { href: "/automations", label: "Automations", icon: Workflow, ownerOnly: true },
      { href: "/templates", label: "Templates", icon: Mail, ownerOnly: true },
      { href: "/broadcasts", label: "Broadcasts", icon: Megaphone, ownerOnly: true },
      { href: "/messages", label: "Email & push", icon: Send },
    ],
  },
  {
    section: "Business",
    items: [
      { href: "/reports", label: "Reports", icon: FileText },
      { href: "/spend", label: "Marketing spend", icon: Wallet, ownerOnly: true },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const PRESETS: Array<{ value: RangePreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "prev_month", label: "Last month" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom…" },
];

function RangePicker() {
  const { range, setRange, compare, setCompare } = useOps();
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="ops-range">
        Date range
      </label>
      <Select
        id="ops-range"
        className="h-9 w-auto rounded-xl py-0 text-sm"
        value={range.range}
        onChange={(e) => {
          const v = e.target.value as RangePreset;
          setRange(v === "custom" ? { range: v, from: range.from ?? today, to: range.to ?? today } : { range: v });
        }}
      >
        {PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </Select>
      {range.range === "custom" && (
        <>
          <Input aria-label="From" type="date" className="h-9 w-auto rounded-xl text-sm" value={range.from ?? ""} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          <Input aria-label="To" type="date" className="h-9 w-auto rounded-xl text-sm" value={range.to ?? ""} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </>
      )}
      <label className="flex items-center gap-1.5 text-xs text-fg-muted">
        <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="accent-[var(--primary)]" />
        Compare
      </label>
    </div>
  );
}

interface SearchHit {
  id: string;
  email: string;
  display_name: string | null;
  plan: string;
}

function UserSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => {
      api<{ users: SearchHit[] }>(`/api/ops/users/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => {
          setHits(r.users);
          setActive(0);
        })
        .catch(() => setHits([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const go = (h: SearchHit) => {
    setOpen(false);
    setQ("");
    router.push(`/users/${h.id}`);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center gap-2 rounded-xl border border-line bg-card px-3 text-sm text-fg-muted hover:bg-muted">
        <Search className="h-4 w-4" aria-hidden />
        <span className="hidden sm:inline">Search users</span>
        <kbd className="hidden rounded border border-line px-1 text-[10px] sm:inline">⌘K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24" onClick={() => setOpen(false)}>
          <div className="w-full max-w-lg rounded-2xl border border-line bg-card shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Search users">
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Search className="h-4 w-4 text-fg-muted" aria-hidden />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  if (e.target.value.trim().length < 2) setHits([]);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setOpen(false);
                  if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, hits.length - 1));
                  if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
                  if (e.key === "Enter" && hits[active]) go(hits[active]);
                }}
                placeholder="Email or name…"
                aria-label="Search by email or name"
                className="h-12 flex-1 bg-transparent text-sm outline-none"
              />
            </div>
            <ul className="max-h-80 overflow-y-auto p-1" role="listbox">
              {hits.map((h, i) => (
                <li key={h.id} role="option" aria-selected={i === active}>
                  <button type="button" onClick={() => go(h)} onMouseEnter={() => setActive(i)} className={cn("flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm", i === active && "bg-muted")}>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{h.email}</span>
                      {h.display_name && <span className="block truncate text-xs text-fg-muted">{h.display_name}</span>}
                    </span>
                    <span className="text-xs text-fg-muted">{h.plan}</span>
                  </button>
                </li>
              ))}
              {q.trim().length >= 2 && !hits.length && <li className="px-3 py-6 text-center text-sm text-fg-muted">No users found.</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

function ThemeToggle() {
  const toggle = () => {
    const dark = !document.documentElement.classList.contains("dark");
    applyTheme(dark ? "dark" : "light");
  };
  return (
    <button type="button" onClick={toggle} className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card hover:bg-muted" aria-label="Toggle dark mode">
      <Sun className="hidden h-4 w-4 dark:block" aria-hidden />
      <Moon className="h-4 w-4 dark:hidden" aria-hidden />
    </button>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { isOwner } = useOps();
  // On the admin host the browser path has no /ops prefix; on direct /ops access it does.
  const path = pathname.startsWith("/ops") ? pathname.slice(4) || "/" : pathname;
  return (
    <nav aria-label="Admin" className="flex flex-col gap-5 px-3 py-4">
      {NAV.map((group) => (
        <div key={group.section}>
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{group.section}</div>
          <ul className="space-y-0.5">
            {group.items
              .filter((i) => isOwner || !i.ownerOnly)
              .map((item) => {
                const active = item.href === "/" ? path === "/" : path === item.href || path.startsWith(item.href + "/");
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn("flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium", active ? "bg-primary-soft text-primary dark:text-primary-bright" : "text-fg-muted hover:bg-muted hover:text-fg")}
                    >
                      <item.icon className="h-4 w-4" aria-hidden />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function ShellFrame({ children }: { children: ReactNode }) {
  const { me, role } = useOps();
  const [mobileOpen, setMobileOpen] = useState(false);
  const signOut = async () => {
    await supabaseBrowser().auth.signOut();
    // Hard navigation on purpose: clears in-memory state after signing out.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  };
  return (
    <div className="min-h-dvh bg-bg text-fg">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-bg-elevated lg:flex">
        <div className="flex h-14 items-center gap-2 border-b border-line px-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand icon */}
          <img src="/icons/favicon.svg" alt="" className="h-6 w-6" />
          <span className="font-display text-base font-bold italic">Point &amp; Eat</span>
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-fg-muted">Admin</span>
        </div>
        <div className="flex-1 overflow-y-auto">
          <Sidebar />
        </div>
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMobileOpen(false)}>
          <div className="h-full w-64 overflow-y-auto bg-bg-elevated" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <span className="font-display font-bold italic">Point &amp; Eat Admin</span>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded-full p-1 hover:bg-muted">
                <X className="h-5 w-5" />
              </button>
            </div>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      )}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur-xl lg:px-8">
          <button type="button" className="rounded-xl p-2 hover:bg-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <RangePicker />
          <div className="ml-auto flex items-center gap-2">
            <UserSearch />
            <Link href="/settings/notifications" className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card hover:bg-muted" aria-label="My notifications">
              <Bell className="h-4 w-4" />
            </Link>
            <ThemeToggle />
            <div className="hidden text-right text-xs leading-tight md:block">
              <div className="max-w-40 truncate font-medium">{me.name || me.email}</div>
              <div className="text-fg-muted">{role === "owner" ? "Owner" : "Staff"}</div>
            </div>
            <button type="button" onClick={signOut} className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-card hover:bg-muted" aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

export function OpsShell({ role, me, children }: { role: OpsRole; me: { id: string; email: string; name: string | null }; children: ReactNode }) {
  return (
    <OpsProvider role={role} me={me}>
      <ShellFrame>{children}</ShellFrame>
    </OpsProvider>
  );
}
