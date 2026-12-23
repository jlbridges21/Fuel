"use client";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { setSelectedDate, useMe, useRefreshNutrition, type DayResponse } from "@/lib/client/hooks";
import { todayIn } from "@/lib/dates";
import { NATIVE } from "@/lib/native/flag";
import { mealHref } from "@/lib/native/flag";
import { native } from "@/lib/native/native";
import { deliverCode, openIds, resetScans, scanState, setScans, useScanState, withServer, type CameraResult } from "@/lib/native/scans";
import { cleanPath, onShell, tellShell } from "@/lib/native/shell";
import { scanIsOpen, type ScanView } from "@/lib/scan-types";

/**
 * Keeps scans moving, wherever the person is in the app: hands the camera the
 * account's settings, follows scans until they're finished, and puts the
 * result on Home. Drawn once, by the app shell.
 */
export function ScanCenter() {
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = cleanPath(usePathname());
  const me = useMe();
  const refresh = useRefreshNutrition();
  const { local } = useScanState();
  const userId = me.data?.profile.id;
  const days = qc.getQueriesData<DayResponse>({ queryKey: ["day"] }).flatMap(([, d]) => d?.scans ?? []);
  const { features, maxPhotos } = me.data?.ai ?? {};
  const { timezone, units } = me.data?.profile ?? {};

  const signIn = useEffectEvent(async () => {
    if (!NATIVE || !userId) return;
    const { Scans: plugin } = await native();
    const { needsKey } = await plugin.setContext({ userId, timezone, units, maxPhotos, photo: features?.photo !== false, label: features?.label !== false, text: features?.text !== false });
    if (!needsKey) return;
    const { key } = await api<{ key: string }>("/api/device", { method: "POST", json: { label: "iPhone" } });
    await plugin.setKey({ userId, key });
  });

  const reload = useEffectEvent(async () => {
    if (!NATIVE || !userId) return;
    const { Scans: plugin } = await native();
    const { items, online } = await plugin.list({ userId });
    setScans({ local: items, online });
    // The background key was refused (turned off elsewhere): get a new one and carry on.
    if (items.some((i) => i.code === "auth")) await signIn();
  });

  // Hello to the phone's side, each time something it needs to know changes.
  useEffect(() => {
    if (!userId) return;
    const run = () => void signIn().catch(() => undefined);
    run();
    // Also when coming back to the app: a background key that was turned off meanwhile is replaced.
    const back = () => document.visibilityState === "visible" && run();
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", back);
    };
  }, [userId, timezone, units, maxPhotos, features?.photo, features?.label, features?.text]);

  useEffect(() => {
    if (!NATIVE || !userId) return;
    let handle: { remove: () => Promise<void> } | null = null;
    let gone = false;
    const run = () => void reload().catch(() => undefined);
    void native()
      .then((p) => p.Scans.addListener("changed", run))
      .then((h) => (gone ? void h.remove() : (handle = h)))
      .catch(() => undefined);
    run();
    tellShell("hello");
    return () => {
      gone = true;
      void handle?.remove();
      resetScans();
    };
  }, [userId]);

  // Anything logged, edited or deleted reaches Apple Health a moment later.
  const day = qc.getQueryCache();
  useEffect(() => {
    if (!NATIVE || !userId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Refreshing Home because of new Health data is no reason to sync with Health again.
    let quietUntil = 0;
    let handle: { remove: () => Promise<void> } | undefined;
    void native()
      .then(({ Health }) =>
        Health.addListener("imported", () => {
          quietUntil = Date.now() + 8000;
          ["day", "weights", "progress", "activity-history", "health-score"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
        }),
      )
      .then((h) => (handle = h))
      .catch(() => undefined);
    const soon = (wait = 1500) => {
      if (Date.now() < quietUntil) return;
      clearTimeout(timer);
      timer = setTimeout(() => void native().then(({ Health }) => Health.sync()).catch(() => undefined), wait);
    };
    soon(3000);
    const stop = day.subscribe((e) => {
      if (e.type === "updated" && e.action.type === "success" && (e.query.queryKey[0] === "day" || e.query.queryKey[0] === "weights")) soon();
    });
    return () => {
      clearTimeout(timer);
      stop();
      void handle?.remove();
    };
  }, [userId, day, qc]);

  // What came back from the camera.
  const cameraDone = useEffectEvent((r: CameraResult | { result: "closed" }) => {
    if (deliverCode(r)) return;
    const onLogPage = pathname.startsWith("/log/");
    const go = (href: string) => (onLogPage ? router.replace(href) : router.push(href));
    switch (r.result) {
      case "sent":
        setSelectedDate(r.date, todayIn(timezone ?? "UTC"));
        void reload();
        if (pathname !== "/") router.replace("/");
        // On small screens the new card can be below the fold.
        setTimeout(() => {
          window.scrollTo({ top: 0 });
          document.querySelector("[data-testid=scan-card]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }, 450);
        return;
      case "barcode":
        return go(r.code ? `/log/barcode?code=${encodeURIComponent(r.code)}` : "/log/barcode");
      case "describe":
        return go("/log/describe");
      case "search":
        return go("/log/search");
      case "problem":
        return void toast.error("That photo couldn't be saved. Your iPhone may be out of space.");
    }
  });
  useEffect(() => onShell<CameraResult>("camera", (r) => cameraDone(r)), []);

  // Follow scans the server is working on. The phone's queue follows them too, but only for notifications.
  const watching = openIds(local, withServer(days, scanState().server));
  const key = watching.sort().join(",");
  const finish = useEffectEvent(async (done: ScanView[]) => {
    const meals = done.filter((s) => s.status === "done" && s.entry_id);
    if (meals.length) setScans((s) => ({ fresh: { ...s.fresh, ...Object.fromEntries(meals.map((m) => [m.entry_id!, { confidence: m.confidence ?? null }])) } }));
    // Fetch the day first, so the finished meal takes the card's place with nothing missing in between.
    await qc.refetchQueries({ queryKey: ["day"] });
    refresh();
    if (NATIVE && userId) {
      const { Scans: plugin } = await native();
      for (const s of done) await plugin.settled({ userId, id: s.id });
    }
    for (const m of meals)
      if (pathname !== "/") toast.success(`${m.entry_name ?? "Meal"} logged`, { action: { label: "View", onClick: () => router.push(mealHref(m.entry_id!)) } });
      else tellShell("haptic", { kind: "success" });
  });
  useEffect(() => {
    if (!key) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const ask = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") {
        try {
          const { scans } = await api<{ scans: ScanView[] }>(`/api/scans?ids=${key}`);
          if (stop) return;
          setScans((s) => ({ server: { ...s.server, ...Object.fromEntries(scans.map((x) => [x.id, x])) } }));
          const done = scans.filter((s) => !scanIsOpen(s));
          if (done.length) await finish(done);
        } catch {
          /* asked again shortly */
        }
      }
      if (!stop) timer = setTimeout(ask, Date.now() - started < 60_000 ? 1500 : 5000);
    };
    void ask();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void ask();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key]);

  return null;
}
