"use client";
/**
 * The iPhone app's camera and scan queue (ios/App/Native/Scans), seen from the
 * pages. A scan first exists only on the phone; once the server has it, the
 * server's word counts. On the website there is no queue, only the server's part.
 */
import { outOfScans } from "../client/paywall";
import { useSyncExternalStore } from "react";
import type { Confidence } from "@/lib/nutrition/types";
import { scanIsOpen, type ScanStatus, type ScanView } from "@/lib/scan-types";
import { NATIVE } from "./flag";
import { native } from "./native";

export interface LocalScan {
  id: string;
  kind: "photo" | "label" | "text";
  /** `waiting`: not on the server yet. `failed`: the server refused it for good. */
  state: "waiting" | "sent" | "failed";
  local_date: string;
  captured_at: string;
  /** Failed attempts so far. */
  trying: number;
  description?: string;
  code?: string;
  message?: string;
  /** A file on this phone. */
  photo?: string;
}

export interface ScansPlugin {
  setContext(o: { userId?: string; timezone?: string; units?: string; maxPhotos?: number; photo?: boolean; label?: boolean; text?: boolean }): Promise<{ needsKey: boolean }>;
  setKey(o: { userId: string; key: string }): Promise<void>;
  openCamera(o: { mode?: CameraMode; day?: string; dayLabel?: string; library?: boolean; only?: boolean }): Promise<void>;
  prepareCamera(): Promise<void>;
  list(o: { userId: string }): Promise<{ online: boolean; items: LocalScan[] }>;
  retry(o: { userId: string; id: string }): Promise<void>;
  describe(o: { userId: string; id: string; text: string }): Promise<void>;
  cancel(o: { userId: string; id: string }): Promise<void>;
  /** The result is on screen: the phone's copy can go. */
  settled(o: { userId: string; id: string }): Promise<void>;
  unsent(o: { userId: string }): Promise<{ count: number }>;
  erase(o: { userId: string }): Promise<{ key: string | null }>;
  addListener(event: "changed", fn: () => void): Promise<{ remove: () => Promise<void> }>;
}

export type CameraMode = "food" | "barcode" | "label";
export type CameraResult = { result: "sent"; id: string; date: string } | { result: "barcode"; code?: string } | { result: "describe" | "search" | "problem" };

/** What a card shows. Everything a scan can be, on the phone or the server. */
export interface ScanCardData {
  id: string;
  kind: ScanView["kind"];
  status: ScanStatus | "waiting";
  local_date: string;
  captured_at: string;
  description: string | null;
  photo: string | null;
  code: string | null;
  message: string | null;
  trying: number;
  /** Still in the phone's queue. */
  local: boolean;
}

export function mergeScans(local: LocalScan[], server: ScanView[], photoUrl: (file: string) => string = (f) => f): ScanCardData[] {
  const out = new Map<string, ScanCardData>();
  for (const s of server)
    out.set(s.id, { id: s.id, kind: s.kind, status: s.status, local_date: s.local_date, captured_at: s.captured_at, description: s.description, photo: s.photo_url, code: s.code, message: s.message, trying: 0, local: false });
  for (const l of local) {
    const known = out.get(l.id);
    // The phone's own photo loads at once and never expires.
    const photo = l.photo ? photoUrl(l.photo) : null;
    if (known) out.set(l.id, { ...known, photo: photo ?? known.photo, local: true });
    else
      out.set(l.id, {
        id: l.id,
        kind: l.kind,
        status: l.state === "sent" ? "queued" : l.state,
        local_date: l.local_date,
        captured_at: l.captured_at,
        description: l.description ?? null,
        photo,
        code: l.code ?? null,
        message: l.message ?? null,
        trying: l.trying,
        local: true,
      });
  }
  return [...out.values()].filter((s) => s.status !== "canceled").sort((a, b) => b.captured_at.localeCompare(a.captured_at));
}

// ---- What this phone and the server last said -------------------------------------

interface State {
  local: LocalScan[];
  /** Newer than what Home's saved day says. */
  server: Record<string, ScanView>;
  /** The phone's own view of the connection, which knows more than the web page's. */
  online: boolean;
  /** Meals that just came out of a scan, for the quick-fix bar. */
  fresh: Record<string, { confidence: Confidence | null }>;
}
const EMPTY: State = { local: [], server: {}, online: true, fresh: {} };
let state = EMPTY;
const listeners = new Set<() => void>();

export function setScans(change: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof change === "function" ? change(state) : change) };
  listeners.forEach((l) => l());
}
export const scanState = () => state;
export const resetScans = () => setScans(EMPTY);

export function useScanState(): State {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => EMPTY,
  );
}

export const withServer = (day: ScanView[], newer: Record<string, ScanView>) => day.map((s) => newer[s.id] ?? s);
/** Scans the server is still working on: worth asking about again soon. */
export const openIds = (local: LocalScan[], server: ScanView[]) => [...new Set([...server.filter(scanIsOpen).map((s) => s.id), ...local.filter((l) => l.state === "sent").map((l) => l.id)])];

// ---- The camera ----------------------------------------------------------------

let wantsCode: ((code: string | null) => void) | null = null;

export async function openCamera(o: { mode?: CameraMode; day?: string; dayLabel?: string; library?: boolean } = {}) {
  if (o.mode !== "barcode" && outOfScans()) return;
  wantsCode?.(null);
  wantsCode = null;
  await (await native()).Scans.openCamera(o);
}

/** Scan one barcode for a form that's already open. */
export async function scanBarcode(): Promise<string | null> {
  wantsCode?.(null);
  const answer = new Promise<string | null>((resolve) => (wantsCode = resolve));
  await (await native()).Scans.openCamera({ mode: "barcode", only: true });
  return answer;
}

/** True when a form was waiting for this result. */
export function deliverCode(r: CameraResult | { result: "closed" }): boolean {
  if (!wantsCode) return false;
  wantsCode(r.result === "barcode" ? (r.code ?? null) : null);
  wantsCode = null;
  return true;
}

export const prepareCamera = () => void (NATIVE && native().then((p) => p.Scans.prepareCamera()).catch(() => undefined));
