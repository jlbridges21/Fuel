"use client";
/**
 * Offline outbox: logging actions made without a connection are kept on this
 * device and sent when the connection returns, in order.
 *
 * Safety: meal logs carry a client_request_id, so the server stores each one
 * once even if a send is retried after a lost response. Actions without that
 * guarantee (water, weigh-ins) are only queued when the device is offline
 * before sending — never after a send that may have reached the server.
 */
import { useSyncExternalStore } from "react";
import { api, ApiError } from "./api";

const KEY = "fuel-outbox-v1";
const EVENT = "fuel-outbox";

export interface OutboxItem {
  id: string;
  path: string;
  json: unknown;
  /** Short description for the "waiting to sync" list, e.g. "Banana · 105 cal". */
  label: string;
  createdAt: string;
  attempts: number;
}

function read(): OutboxItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

let cache: OutboxItem[] | null = null;
function write(items: OutboxItem[]) {
  cache = items;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage full or blocked: keep in memory for this session */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function outboxItems(): OutboxItem[] {
  if (typeof window === "undefined") return [];
  if (!cache) cache = read();
  return cache;
}

export function useOutbox(): OutboxItem[] {
  return useSyncExternalStore(
    (cb) => {
      const fromOtherTab = (e: StorageEvent) => {
        if (e.key !== KEY) return;
        cache = read();
        cb();
      };
      window.addEventListener(EVENT, cb);
      window.addEventListener("storage", fromOtherTab);
      return () => {
        window.removeEventListener(EVENT, cb);
        window.removeEventListener("storage", fromOtherTab);
      };
    },
    outboxItems,
    () => EMPTY,
  );
}
const EMPTY: OutboxItem[] = [];

const isOffline = () => typeof navigator !== "undefined" && !navigator.onLine;
const isNetworkError = (e: unknown) => e instanceof ApiError && (e.code === "offline" || e.code === "network");

/**
 * POST now, or keep it for later when there's no connection.
 * `idempotent`: the body has a client_request_id, so it's safe to queue after a
 * failed send too (not just when offline up front).
 */
export async function postOrQueue<T>(path: string, json: unknown, opts: { label: string; idempotent: boolean }): Promise<{ queued: false; data: T } | { queued: true }> {
  const enqueue = () => {
    write([...outboxItems(), { id: crypto.randomUUID(), path, json, label: opts.label, createdAt: new Date().toISOString(), attempts: 0 }]);
    return { queued: true as const };
  };
  if (isOffline()) return enqueue();
  try {
    return { queued: false, data: await api<T>(path, { method: "POST", json }) };
  } catch (e) {
    if (opts.idempotent && isNetworkError(e)) return enqueue();
    throw e;
  }
}

let flushing = false;
/** Send everything waiting, oldest first. Stops at the first network failure. */
export async function flushOutbox(): Promise<{ sent: number; failed: string[] }> {
  if (flushing || isOffline() || !outboxItems().length) return { sent: 0, failed: [] };
  flushing = true;
  let sent = 0;
  const failed: string[] = [];
  try {
    for (const item of [...outboxItems()]) {
      try {
        await api(item.path, { method: "POST", json: item.json });
        sent++;
        write(outboxItems().filter((x) => x.id !== item.id));
      } catch (e) {
        if (isNetworkError(e) || (e instanceof ApiError && (e.status >= 500 || e.status === 429 || e.status === 408))) {
          write(outboxItems().map((x) => (x.id === item.id ? { ...x, attempts: x.attempts + 1 } : x)));
          break; // try again later
        }
        // Rejected for good (e.g. the meal it copies was deleted): drop it and say so.
        failed.push(item.label);
        write(outboxItems().filter((x) => x.id !== item.id));
      }
    }
  } finally {
    flushing = false;
  }
  return { sent, failed };
}
