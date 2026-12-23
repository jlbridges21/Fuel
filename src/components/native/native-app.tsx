"use client";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { UpdateGate } from "@/components/native/update-gate";
import { Button } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import { setOutboxOwner } from "@/lib/client/outbox";
import { PROFILE_CHANGED, sendPendingApple } from "@/lib/native/apple";
import { keepSaved, loadSavedData } from "@/lib/native/cache";
import { nativeConfig } from "@/lib/native/flag";
import { resolveAppLink } from "@/lib/native/links";
import { native } from "@/lib/native/native";
import { setPurchaser, watchPurchases } from "@/lib/native/purchases";
import { refreshPushRegistration } from "@/lib/native/push";
import { cleanPath as clean, installHistory, onShell, screenChanged, tellShell } from "@/lib/native/shell";
import { loadNativeSession, useNativeSession } from "@/lib/native/session";

/** Pages for people who aren't signed in; signed-in people are sent Home. */
const SIGNED_OUT = ["/login", "/signup"];
/** Pages that make sense either way (choosing a new password happens just after a code signs you in). */
const EITHER = ["/forgot-password", "/reset-password", "/privacy", "/support"];

// Before the router records its first entry.
installHistory();

/**
 * Wraps every page of the iPhone app. The launch screen stays up until we know
 * who is signed in and their saved data is in place, so the first thing drawn
 * is the real page: never a blank screen, sign-in flash or empty Home.
 */
export function NativeApp({ children }: { children: ReactNode }) {
  const session = useNativeSession();
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = clean(usePathname());
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const userId = session.state === "in" ? session.userId : null;

  useEffect(() => void loadNativeSession(), []);
  useEffect(() => {
    const refresh = () => void qc.invalidateQueries({ queryKey: ["me"] });
    window.addEventListener(PROFILE_CHANGED, refresh);
    return () => window.removeEventListener(PROFILE_CHANGED, refresh);
  }, [qc]);

  // Load this person's saved data, then keep it up to date. Never mix people.
  useEffect(() => {
    if (session.state === "loading" || session.state === "error") return;
    if (!userId) {
      qc.clear();
      void setOutboxOwner(null).catch(() => undefined);
      // The camera, widgets and Siri know nobody is signed in.
      void native().then((p) => p.Scans.setContext({})).catch(() => undefined);
      void setPurchaser(null);
      setReadyFor("out");
      return;
    }
    let stop: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      qc.clear();
      // Lets a saved day be refreshed even when Home hasn't been opened since launch (see keepSaved).
      qc.setQueryDefaults(["day"], { queryFn: ({ queryKey }) => api(`/api/day?date=${String(queryKey[1])}`) });
      await loadSavedData(qc, userId);
      await setOutboxOwner(userId).catch(() => undefined);
      if (cancelled) return;
      const parts = [keepSaved(qc, userId), watchPurchases(qc, userId)];
      stop = () => parts.forEach((p) => p());
      setReadyFor(userId);
      void sendPendingApple();
      void refreshPushRegistration();
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [session.state, userId, qc]);

  const either = EITHER.includes(pathname);
  const signedOutPage = SIGNED_OUT.includes(pathname);
  const identity = userId ?? (session.state === "out" ? "out" : null);
  const loaded = identity !== null && readyFor === identity;
  const inPlace = either || (userId ? !signedOutPage : signedOutPage);

  useEffect(() => {
    if (loaded && !inPlace) router.replace(userId ? "/" : "/login");
  }, [loaded, inPlace, userId, router]);

  const show = loaded && inPlace;
  const splashHidden = useRef(false);
  useEffect(() => {
    if ((!show && session.state !== "error") || splashHidden.current) return;
    splashHidden.current = true;
    // Two frames: the page has been painted behind the launch screen.
    requestAnimationFrame(() => requestAnimationFrame(() => void hideLaunchScreen()));
  }, [show, session.state]);

  // Not before the page can be shown: signed out, the tab bar would flash over the launch screen.
  useLayoutEffect(() => {
    if (show) screenChanged(pathname);
  }, [pathname, show]);
  useShell();
  useNativeLinks(loaded && Boolean(userId));
  useKeyboard();

  if (session.state === "error")
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-fg-muted">Your iPhone couldn&apos;t open your saved sign-in. Unlock it and try again.</p>
        <Button onClick={() => void loadNativeSession()}>Try again</Button>
      </div>
    );
  return <UpdateGate>{show ? children : null}</UpdateGate>;
}

/**
 * The plugin ignores hide() until its own copy of the launch screen has
 * finished appearing, which a fast start beats. Extra calls do nothing.
 */
async function hideLaunchScreen() {
  const { SplashScreen } = await native();
  for (const wait of [0, 100, 200, 400, 800, 1500]) {
    await new Promise((r) => setTimeout(r, wait));
    await SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
  }
}

/** Taps on the native tab bar, the back swipe and pull to refresh. */
function useShell() {
  const router = useRouter();
  const qc = useQueryClient();
  useEffect(() => {
    try {
      tellShell("theme", { mode: localStorage.getItem("fuel-theme") ?? "system" });
    } catch {
      /* ignore */
    }
    const stop = [
      onShell<{ path: string }>("tab", ({ path }) => router.replace(path, { scroll: false })),
      onShell("back", () => window.history.back()),
      onShell("refresh", () => {
        const started = Date.now();
        void qc.refetchQueries({ type: "active" }).finally(() => {
          // Long enough to be seen, so a quick answer doesn't look like nothing happened.
          setTimeout(() => tellShell("refreshed"), Math.max(0, 600 - (Date.now() - started)));
        });
      }),
    ];
    return () => stop.forEach((s) => s());
  }, [router, qc]);
}

/** While typing: hide the tab bar and keep the field being edited in view. */
function useKeyboard() {
  useEffect(() => {
    const root = document.documentElement;
    const showing = () => root.setAttribute("data-keyboard", "");
    const shown = () => {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement) || !field.matches("input, textarea, [contenteditable]")) return;
      const { top, bottom } = field.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) field.scrollIntoView({ block: "center" });
    };
    const hiding = () => root.removeAttribute("data-keyboard");
    window.addEventListener("keyboardWillShow", showing);
    window.addEventListener("keyboardDidShow", shown);
    window.addEventListener("keyboardWillHide", hiding);
    // The "Done" bar: number pads have no other way to close.
    void native().then(({ Keyboard }) => Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => undefined));
    return () => {
      window.removeEventListener("keyboardWillShow", showing);
      window.removeEventListener("keyboardDidShow", shown);
      window.removeEventListener("keyboardWillHide", hiding);
      hiding();
    };
  }, []);
}

/** Notification taps, links back into the app, and websites opened from it. */
function useNativeLinks(canNavigate: boolean) {
  const router = useRouter();
  const waiting = useRef<string | null>(null);
  const allowed = useRef(canNavigate);

  const open = useCallback(
    (link: string) => {
      const target = resolveAppLink(link, nativeConfig().apiUrl);
      if (target.kind === "app") router.push(target.path);
      else if (target.kind === "web") void native().then(({ Browser }) => Browser.open({ url: target.url }));
    },
    [router],
  );

  useEffect(() => {
    allowed.current = canNavigate;
    if (canNavigate && waiting.current) {
      const link = waiting.current;
      waiting.current = null;
      open(link);
    }
  }, [canNavigate, open]);

  useEffect(() => {
    const fromShell = onShell<{ url: string }>("open", ({ url }) => (allowed.current ? open(url) : (waiting.current = url)));
    const handles: Array<{ remove: () => Promise<void> }> = [];
    let gone = false;
    void (async () => {
      const { App, PushNotifications } = await native();
      const add = (h: { remove: () => Promise<void> }) => (gone ? void h.remove() : handles.push(h));
      add(
        await PushNotifications.addListener("pushNotificationActionPerformed", (a) => {
          const url = (a.notification.data as { url?: unknown } | undefined)?.url;
          if (typeof url !== "string") return;
          // A tap that launches the app arrives before the page is ready.
          if (allowed.current) open(url);
          else waiting.current = url;
        }),
      );
      add(
        await App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) void PushNotifications.removeAllDeliveredNotifications().catch(() => undefined);
        }),
      );
    })();
    // Other websites open in a Safari sheet inside the app instead of leaving it.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const href = a?.getAttribute("href") ?? "";
      if (!/^https:\/\//i.test(href) || e.defaultPrevented) return;
      e.preventDefault();
      void native().then(({ Browser }) => Browser.open({ url: href }));
    };
    document.addEventListener("click", onClick);
    return () => {
      gone = true;
      fromShell();
      handles.forEach((h) => void h.remove());
      document.removeEventListener("click", onClick);
    };
  }, [open]);
}
