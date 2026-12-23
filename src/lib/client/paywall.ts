"use client";
import { useSyncExternalStore } from "react";
import { NATIVE } from "../native/flag";

/** The one plans sheet in the app shell. Any screen can open it; only the iPhone app sells plans. */
export type PaywallReason = "trial_ended" | "scan" | "low_scans" | "profile";
let reason: PaywallReason | null = null;
const listeners = new Set<() => void>();
const set = (r: PaywallReason | null) => {
  reason = r;
  listeners.forEach((l) => l());
};

export function openPaywall(r: PaywallReason) {
  if (!NATIVE || reason) return;
  // Before the sheet takes the focus, or the keyboard stays up and covers the plans.
  if (typeof document !== "undefined") (document.activeElement as HTMLElement | null)?.blur?.();
  set(r);
}
export const closePaywall = () => set(null);
export const usePaywall = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => reason,
    () => null,
  );

/** Free scans left, or null for "no limit" and "not known yet". Kept here so the camera can ask before opening. */
let left: number | null = null;
export const setScansLeft = (n: number | null) => void (left = n);
/** True when a new AI scan would only be refused. Shows the plans instead. */
export function outOfScans(): boolean {
  if (!NATIVE || left !== 0) return false;
  openPaywall("scan");
  return true;
}
