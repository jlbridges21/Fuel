"use client";
import { NativeApp } from "@/components/native/native-app";
import { NATIVE } from "@/lib/native/flag";
import { tellShell } from "@/lib/native/shell";
import { isAdminHost, isMarketingHost } from "@/lib/site/hosts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster, toast } from "sonner";
import { ApiError } from "@/lib/client/api";
import { startCrashReporting } from "@/lib/client/crash";

export function applyTheme(theme: "system" | "light" | "dark") {
  try {
    localStorage.setItem("fuel-theme", theme);
  } catch {
    /* ignore */
  }
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  // Native pickers, menus and the tab bar follow the app's own setting too.
  if (NATIVE) tellShell("theme", { mode: theme });
}

function useServiceWorker() {
  useEffect(() => {
    if (NATIVE || !("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    // The marketing site (pointandeat.com) is not the app: no service worker or offline shell there.
    if (isMarketingHost(location.host) || isAdminHost(location.host)) return;
    let reloading = false;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        const promptUpdate = (w: ServiceWorker) => {
          toast("A new version of Point & Eat is available", {
            duration: Infinity,
            action: { label: "Update", onClick: () => w.postMessage("SKIP_WAITING") },
          });
        };
        if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const w = reg.installing;
          w?.addEventListener("statechange", () => {
            if (w.state === "installed" && navigator.serviceWorker.controller) promptUpdate(w);
          });
        });
        // Check for updates when the app comes back to the foreground.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") reg.update().catch(() => undefined);
        });
      })
      .catch(() => undefined);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }, []);
}

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => void startCrashReporting().catch(() => undefined), []);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (count, err) => !(err instanceof ApiError && ((err.status >= 400 && err.status < 500) || (NATIVE && err.status === 0))) && count < 2,
            refetchOnWindowFocus: true,
            // The iPhone app always tries (failing fast offline) and keeps saved screens in memory for the session.
            ...(NATIVE ? { networkMode: "always" as const, gcTime: Infinity } : {}),
          },
        },
      }),
  );
  useServiceWorker();
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      let t = "system";
      try {
        t = localStorage.getItem("fuel-theme") ?? "system";
      } catch {
        /* ignore */
      }
      if (t === "system") document.documentElement.classList.toggle("dark", mq.matches);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return (
    <QueryClientProvider client={client}>
      {NATIVE ? <NativeApp>{children}</NativeApp> : children}
      <Toaster position="top-center" richColors closeButton offset="calc(env(safe-area-inset-top) + 12px)" mobileOffset={{ top: "calc(env(safe-area-inset-top) + 12px)" }} toastOptions={{ className: "!rounded-2xl" }} />
    </QueryClientProvider>
  );
}
