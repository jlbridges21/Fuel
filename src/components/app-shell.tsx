"use client";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, Home, Plus, Sparkles, User, WifiOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { GlobalSheets } from "@/components/health/global-sheets";
import { LogSheet } from "@/components/log/log-sheet";
import { applyTheme } from "@/components/providers";
import { Button, cn } from "@/components/ui/primitives";
import { useMe, useOnline } from "@/lib/client/hooks";
import { haptic } from "@/lib/client/api";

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

  const hideNav = pathname === "/onboarding" || pathname.startsWith("/log/") || pathname.startsWith("/meal/");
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
            <WifiOff className="h-3.5 w-3.5" /> You&apos;re offline — logging and AI need a connection.
          </div>
        </div>
      )}
      <main className={cn(!hideNav && "pb-nav")}>{children}</main>
      <Suspense fallback={null}>
        <OpenLogFromQuery onOpen={() => setLogOpen(true)} />
      </Suspense>
      {!hideNav && (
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
              <NavTab key={t.href} {...t} active={pathname.startsWith(t.href)} />
            ))}
          </div>
        </nav>
      )}
      <LogSheet open={logOpen} onOpenChange={setLogOpen} />
      <GlobalSheets />
    </div>
  );
}

function NavTab({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Home; active: boolean }) {
  return (
    <Link href={href} className={cn("flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition", active ? "text-primary dark:text-primary-bright" : "text-fg-subtle")} aria-current={active ? "page" : undefined}>
      <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 2} />
      {label}
    </Link>
  );
}
