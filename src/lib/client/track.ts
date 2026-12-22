"use client";
import { useEffect } from "react";
import { apiFetch } from "./http";

const KEY = "pe-app-opened";

/** Today's date on this device, YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Record app_opened at most once per local day (the server dedupes too). Never throws. */
export function trackAppOpened(): void {
  try {
    const today = localDate();
    if (localStorage.getItem(KEY) === today) return;
    localStorage.setItem(KEY, today);
    void apiFetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "app_opened", local_date: today }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* analytics never breaks the app */
  }
}

/** Someone opened a notification we sent: `id` is the message ID added to its link. Never throws. */
export function trackPushOpened(id: string): void {
  void apiFetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "push_clicked", props: { message_id: id } }),
    keepalive: true,
  }).catch(() => undefined);
}

/** Call from the signed-in app shell: fires on mount and when the app comes back to the foreground. */
export function useAppOpened(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) return;
    trackAppOpened();
    const onVisible = () => document.visibilityState === "visible" && trackAppOpened();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [signedIn]);
}
