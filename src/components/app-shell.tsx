"use client";
import { AiConsentSheet } from "@/components/ai-consent";
import { Paywall } from "@/components/billing/paywall";
import { TermsGate } from "@/components/auth/terms-gate";
import { NATIVE } from "@/lib/native/flag";
import { cleanPath, hasShell, isTab, onShell } from "@/lib/native/shell";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, Home, Plus, Sparkles, User, WifiOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { GlobalSheets } from "@/components/health/global-sheets";
import { LogSheet } from "@/components/log/log-sheet";
import { ScanCenter } from "@/components/native/scan-center";
import { openCamera } from "@/lib/native/scans";
import type { TabHost as TabHostType } from "@/components/native/tab-host";
import { applyTheme } from "@/components/providers";
import { Button, cn } from "@/components/ui/primitives";
import { useMe, useOnline } from "@/lib/client/hooks";
import { api, haptic } from "@/lib/client/api";
import { setScansLeft } from "@/lib/client/paywall";
import { flushOutbox, setOutboxOwner, setOutboxZone, useOutbox } from "@/lib/client/outbox";
import { trackPushOpened, useAppOpened } from "@/lib/client/track";
import { toast } from "sonner";

// Compiled out of the website, which shows one page at a time.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const TabHost: typeof TabHostType | null = process.env.NEXT_PUBLIC_NATIVE === "1" ? require("./native/tab-host").TabHost : null;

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

/** Links in notifications carry ?pe_msg=<message id>. Count the tap once, then tidy the address. */
function CountNotificationTap() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const id = params.get("pe_msg");
  useEffect(() => {
    if (!id) return;
    if (/^[0-9a-f-]{36}$/i.test(id)) trackPushOpened(id);
    const rest = new URLSearchParams(params);
    rest.delete("pe_msg");
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [id, params, pathname, router]);
  return null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const me = useMe();
  const qc = useQueryClient();
  const online = useOnline();
  const [logOpen, setLogOpen] = useState(false);
  useAppOpened(Boolean(me.data));
  const timeZone = me.data?.profile.timezone;
  useEffect(() => setOutboxZone(timeZone), [timeZone]);
  const scansLeft = me.data?.plan?.remaining ?? null;
  useEffect(() => setScansLeft(scansLeft), [scansLeft]);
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
  const userId = me.data?.profile.id;
  useEffect(() => {
    // The iPhone app does this before the first screen; doing it again only matters if that failed.
    if (userId) void setOutboxOwner(userId).catch(() => undefined);
  }, [userId]);
  useEffect(() => {
    const run = async () => {
      const r = await flushOutbox();
      if (r.sent) {
        ["day", "suggestions", "weights", "progress", "favorites"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
        toast.success(`Synced ${r.sent} item${r.sent === 1 ? "" : "s"} logged offline`);
      }
      for (const f of r.failed) toast.error(`Couldn't save "${f}". Please log it again.`);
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
    if (me.data && !me.data.auth?.termsNeeded && !me.data.profile.onboarding_completed && pathname !== "/onboarding") router.replace("/onboarding");
  }, [me.data, pathname, router]);

  const onLogPress = () => {
    if (!hasShell()) haptic(); // the native button has its own
    if (me.data?.profile.preferences?.logButtonAction === "camera" && me.data.ai.features.photo) void (NATIVE ? openCamera() : router.push("/log/scan"));
    else setLogOpen(true);
  };

  // The native tab bar's log button.
  const logPressed = useEffectEvent(onLogPress);
  useEffect(() => onShell("log", () => logPressed()), []);

  if (me.isError && !me.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <Image src="/icons/mark.svg" alt="" width={56} height={56} />
        <p className="text-fg-muted">{(me.error as Error)?.message ?? "Couldn't load your account."}</p>
        <Button onClick={() => me.refetch()}>Try again</Button>
      </div>
    );
  }

  if (me.data?.auth?.termsNeeded) return <TermsGate me={me.data} />;

  const hideNav = pathname === "/onboarding" || pathname === "/profile/goals/change" || pathname.startsWith("/log/") || pathname === "/meal" || pathname.startsWith("/meal/");
  return (
    <div className="min-h-dvh">
      {!online && (
        <div className="pt-safe fixed inset-x-0 top-0 z-40 bg-warning text-white">
          <div className="flex items-center justify-center gap-2 py-1.5 text-xs font-medium">
            <WifiOff className="h-3.5 w-3.5" /> You&apos;re offline. Food you log is saved and syncs later. {NATIVE ? "Photos too." : "Photos and AI need a connection."}
          </div>
        </div>
      )}
      <main className={cn(!hideNav && (hasShell() && !isTab(cleanPath(pathname)) ? "pb-screen" : "pb-nav"))}>{TabHost ? <TabHost path={cleanPath(pathname)}>{children}</TabHost> : children}</main>
      <ScanCenter />
      <Suspense fallback={null}>
        <CountNotificationTap />
        <OpenLogFromQuery onOpen={() => setLogOpen(true)} />
      </Suspense>
      {!hideNav && !hasShell() && (
        <nav className="tab-bar pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl" aria-label="Main">
          <div className="relative mx-auto grid h-16 max-w-xl grid-cols-5 items-center px-2">
            {TABS.slice(0, 2).map((t) => (
              <NavTab key={t.href} {...t} active={pathname === t.href} />
            ))}
            <div className="flex justify-center">
              <button
                onClick={onLogPress}
                aria-label="Log food"
                className="brand-gradient -mt-7 flex h-16 w-16 items-center justify-center rounded-full text-white shadow-[0_10px_24px_-6px_rgb(0_102_245/0.6)] ring-4 ring-bg transition active:scale-95"
              >
                <Plus className="h-8 w-8" strokeWidth={2.5} />
              </button>
            </div>
            {TABS.slice(2).map((t) => (
              <NavTab key={t.href} {...t} active={pathname.startsWith(t.href)} dot={!NATIVE && t.href === "/profile" && (me.data?.supportUnread ?? 0) > 0} />
            ))}
          </div>
        </nav>
      )}
      <LogSheet open={logOpen} onOpenChange={setLogOpen} />
      <GlobalSheets />
      <AiConsentSheet />
      <Paywall />
    </div>
  );
}

function NavTab({ href, label, icon: Icon, active, dot }: { href: string; label: string; icon: typeof Home; active: boolean; dot?: boolean }) {
  return (
    <Link href={href} className={cn("relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition", active ? "font-semibold text-primary dark:text-primary-bright" : "text-fg-subtle")} aria-current={active ? "page" : undefined} aria-label={dot ? `${label} (new messages)` : undefined}>
      {active && <span className="absolute top-0 h-[3px] w-6 rounded-full bg-primary dark:bg-primary-bright" aria-hidden />}
      <span className="relative">
        <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 2} />
        {dot && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-[var(--nav-bg)]" data-testid="nav-dot" />}
      </span>
      {label}
    </Link>
  );
}
