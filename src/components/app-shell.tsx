"use client";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, CalendarDays, CalendarRange, Home, LineChart, Plus, Sparkles, User, WifiOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { GlobalSheets } from "@/components/health/global-sheets";
import { lastPath, rememberPath, storedExperience } from "@/components/run/app-switcher";
import { LogSheet } from "@/components/log/log-sheet";
import { applyTheme } from "@/components/providers";
import { Button, cn } from "@/components/ui/primitives";
import { useMe, useOnline } from "@/lib/client/hooks";
import { api, haptic } from "@/lib/client/api";
import { flushOutbox, useOutbox } from "@/lib/client/outbox";
import { toast } from "sonner";

const RUN_TABS = [
  { href: "/run", label: "Today", icon: CalendarDays },
  { href: "/run/plan", label: "Plan", icon: CalendarRange },
  { href: "/run/progress", label: "Progress", icon: LineChart },
  { href: "/run/coach", label: "Coach", icon: Sparkles },
  { href: "/run/profile", label: "Profile", icon: User },
];

const TABS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/progress", label: "Progress", icon: BarChart3 },
  { href: "/coach", label: "Coach", icon: Sparkles },
  { href: "/profile", label: "Profile", icon: User },
];

function OpenLogFromQuery({ onOpen }: { onOpen: () => void }) {
  const params = useSearchParams();
  useEffect(() => {
    if (params.get("log") === "1") onOpen();
  }, [params, onOpen]);
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const qc = useQueryClient();
  const online = useOnline();
  const [logOpen, setLogOpen] = useState(false);
  const isRun = pathname === "/run" || pathname.startsWith("/run/");

  // Accent theme follows the experience; remember where the user was in each.
  useEffect(() => {
    document.documentElement.setAttribute("data-exp", isRun ? "run" : "fuel");
    if (pathname !== "/onboarding" && pathname !== "/run/onboarding") rememberPath(isRun ? "run" : "fuel", pathname + (typeof window !== "undefined" ? window.location.search : ""));
  }, [isRun, pathname]);

  // Persist the most recent experience on the account (so it follows the user across devices).
  const savedExp = me.data?.profile.preferences?.lastExperience;
  useEffect(() => {
    if (!me.data) return;
    const exp = isRun ? "run" : "fuel";
    if (savedExp !== exp) api("/api/me", { method: "PATCH", json: { preferences: { lastExperience: exp } } }).catch(() => undefined);
  }, [isRun, savedExp, me.data]);

  // On launch at "/", reopen the experience the user was last using.
  useEffect(() => {
    if (!me.data) return;
    let launched = false;
    try {
      launched = sessionStorage.getItem("fuel-launched") === "1";
      sessionStorage.setItem("fuel-launched", "1");
    } catch {
      /* ignore */
    }
    if (launched || pathname !== "/") return;
    const exp = storedExperience() ?? me.data.profile.preferences?.lastExperience;
    if (exp === "run" && me.data.runEnabled) router.replace(lastPath("run"));
  }, [me.data, pathname, router]);

  // Fuel Run is switched off (lib/run/access): send anyone on a /run page back to Fuel.
  useEffect(() => {
    if (me.data && !me.data.runEnabled && isRun) router.replace("/");
  }, [me.data, isRun, router]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        qc.invalidateQueries({ queryKey: ["day"] });
        qc.invalidateQueries({ queryKey: ["health-status"] });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [qc]);

  // Offline outbox: send anything logged without a connection once it's back.
  const outbox = useOutbox();
  useEffect(() => {
    const run = async () => {
      const r = await flushOutbox();
      if (r.sent) {
        ["day", "suggestions", "weights", "progress", "favorites"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
        toast.success(`Synced ${r.sent} item${r.sent === 1 ? "" : "s"} logged offline`);
      }
      for (const f of r.failed) toast.error(`Couldn't save "${f}" — please log it again.`);
    };
    void run();
    const onVisible = () => document.visibilityState === "visible" && void run();
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", onVisible);
    const t = outbox.length ? window.setInterval(run, 30_000) : undefined;
    return () => {
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", onVisible);
      if (t) window.clearInterval(t);
    };
  }, [qc, outbox.length]);

  // Refresh the training calendar (Runna etc.) once per app session; the server
  // only re-reads it every few hours.
  useEffect(() => {
    if (!me.data) return;
    try {
      if (sessionStorage.getItem("fuel-training-sync") === "1") return;
      sessionStorage.setItem("fuel-training-sync", "1");
    } catch {
      /* ignore */
    }
    api<{ synced: boolean }>("/api/training/sync", { method: "POST", json: {} })
      .then((r) => {
        if (r.synced) void qc.invalidateQueries({ queryKey: ["day"] });
      })
      .catch(() => undefined);
  }, [me.data, qc]);

  useEffect(() => {
    if (me.data?.profile.theme) applyTheme(me.data.profile.theme);
  }, [me.data?.profile.theme]);

  useEffect(() => {
    if (me.data && !me.data.profile.onboarding_completed && pathname !== "/onboarding") router.replace("/onboarding");
  }, [me.data, pathname, router]);

  if (me.isError) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <Image src="/icons/flame-mark.png" alt="" width={56} height={56} />
        <p className="text-fg-muted">{(me.error as Error)?.message ?? "Couldn't load your account."}</p>
        <Button onClick={() => me.refetch()}>Try again</Button>
      </div>
    );
  }

  const hideNav = pathname === "/onboarding" || pathname === "/profile/goals/change" || pathname.startsWith("/log/") || pathname.startsWith("/meal/") || pathname === "/run/onboarding" || pathname.startsWith("/run/log") || pathname === "/run/plan/print";
  const onLogPress = () => {
    haptic();
    if (me.data?.profile.preferences?.logButtonAction === "camera" && me.data.ai.features.photo) router.push("/log/scan");
    else setLogOpen(true);
  };

  return (
    <div className="min-h-dvh">
      {!online && (
        <div className="pt-safe fixed inset-x-0 top-0 z-40 bg-warning text-white">
          <div className="flex items-center justify-center gap-2 py-1.5 text-xs font-medium">
            <WifiOff className="h-3.5 w-3.5" /> You&apos;re offline — food you log is saved and syncs later. Photos and AI need a connection.
          </div>
        </div>
      )}
      <main className={cn(!hideNav && "pb-nav")}>{children}</main>
      <Suspense fallback={null}>
        <OpenLogFromQuery onOpen={() => setLogOpen(true)} />
      </Suspense>
      {!hideNav && isRun && (
        <nav className="no-print pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl" aria-label="Fuel Run">
          <div className="mx-auto grid h-16 max-w-xl grid-cols-5 items-center px-2">
            {RUN_TABS.map((t) => (
              <NavTab key={t.href} {...t} active={t.href === "/run" ? pathname === "/run" || pathname.startsWith("/run/workout") || pathname.startsWith("/run/races") || pathname === "/run/adjust" : pathname.startsWith(t.href)} />
            ))}
          </div>
        </nav>
      )}
      {!hideNav && !isRun && (
        <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl" aria-label="Main">
          <div className="relative mx-auto grid h-16 max-w-xl grid-cols-5 items-center px-2">
            {TABS.slice(0, 2).map((t) => (
              <NavTab key={t.href} {...t} active={pathname === t.href} />
            ))}
            <div className="flex justify-center">
              <button
                onClick={onLogPress}
                aria-label="Log food"
                className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full bg-primary text-white shadow-lg shadow-primary/30 ring-4 ring-bg transition active:scale-95"
              >
                <Plus className="h-8 w-8" strokeWidth={2.5} />
              </button>
            </div>
            {TABS.slice(2).map((t) => (
              <NavTab key={t.href} {...t} active={pathname.startsWith(t.href)} dot={t.href === "/profile" && (me.data?.supportUnread ?? 0) > 0} />
            ))}
          </div>
        </nav>
      )}
      {!isRun && <LogSheet open={logOpen} onOpenChange={setLogOpen} />}
      {!isRun && <GlobalSheets />}
    </div>
  );
}

function NavTab({ href, label, icon: Icon, active, dot }: { href: string; label: string; icon: typeof Home; active: boolean; dot?: boolean }) {
  return (
    <Link href={href} className={cn("flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition", active ? "text-primary dark:text-primary-bright" : "text-fg-subtle")} aria-current={active ? "page" : undefined} aria-label={dot ? `${label} (new messages)` : undefined}>
      <span className="relative">
        <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 2} />
        {dot && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-[var(--nav-bg)]" data-testid="nav-dot" />}
      </span>
      {label}
    </Link>
  );
}
