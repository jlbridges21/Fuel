"use client";
/**
 * Offline outbox: logging actions made without a connection are kept on this
 * device and sent when the connection returns, in order.
 *
 * Safety: every queued action carries a client_request_id, so the server stores
 * it once even if a send is retried after a lost response.
 *
 * Each item belongs to the person who logged it and is only ever sent from
 * their account. The website keeps the list in localStorage; the iPhone app in
 * that person's protected file.
 */
import { useSyncExternalStore } from "react";
import { NATIVE } from "../native/flag";
import { native } from "../native/native";
import { api, ApiError } from "./api";

const KEY = "fuel-outbox-v1";
const EVENT = "fuel-outbox";

export interface OutboxItem {
  id: string;
  /** Who logged it. Missing on items saved before December 2026. */
  userId?: string;
  path: string;
  json: unknown;
  /** Short description for the "waiting to sync" list, e.g. "Banana · 105 cal". */
  label: string;
  createdAt: string;
  attempts: number;
}

const parse = (raw: string | null): OutboxItem[] => {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

let owner: string | null = null;
let zone: string | undefined;
/** The time zone this person's days follow, so something logged offline keeps the time it was logged. */
export const setOutboxZone = (timeZone: string | undefined) => void (zone = timeZone);
const timeNow = () => new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

let all: OutboxItem[] | null = NATIVE ? [] : null;
/** The signed-in person's items: a stable array, as useSyncExternalStore needs. */
let mine: OutboxItem[] | null = null;

const EMPTY: OutboxItem[] = [];

function everything(): OutboxItem[] {
  if (typeof window === "undefined") return EMPTY;
  if (!all) {
    try {
      all = parse(localStorage.getItem(KEY));
    } catch {
      all = [];
    }
  }
  return all;
}

let saving: Promise<void> = Promise.resolve();
/** Resolves once the list is safely stored; rejects if it couldn't be. */
function write(items: OutboxItem[]): Promise<void> {
  all = items;
  mine = null;
  window.dispatchEvent(new Event(EVENT));
  if (!NATIVE) {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      /* storage full or blocked: keep in memory for this session */
    }
    return Promise.resolve();
  }
  const user = owner;
  // Not read yet (the phone was locked while the app started): saying "saved" now would be a lie.
  if (!user) return items.length ? Promise.reject(new Error("no owner")) : Promise.resolve();
  const value = JSON.stringify(items);
  saving = saving.catch(() => undefined).then(async () => (await native()).Store.write({ user, name: "outbox", value }));
  return saving;
}

/** Say who is signed in, before showing or sending anything. */
export async function setOutboxOwner(userId: string | null): Promise<void> {
  if (NATIVE && userId !== owner) {
    all = userId ? parse((await (await native()).Store.read({ user: userId, name: "outbox" })).value) : [];
  }
  owner = userId;
  mine = null;
  // Items saved before they recorded an owner were logged by whoever is signed in on this browser.
  if (userId && everything().some((i) => !i.userId)) void write(everything().map((i) => (i.userId ? i : { ...i, userId })));
  else window.dispatchEvent(new Event(EVENT));
}

export function outboxItems(): OutboxItem[] {
  if (!mine) {
    const items = everything().filter((i) => owner && i.userId === owner);
    mine = items.length ? items : EMPTY;
  }
  return mine;
}

const without = (id: string) => everything().filter((x) => x.id !== id);

/** Throw away this person's waiting items (after they agreed to sign out without them). */
export async function clearOutbox(): Promise<void> {
  const user = owner;
  await write(everything().filter((i) => i.userId !== user)).catch(() => undefined);
}

export function useOutbox(): OutboxItem[] {
  return useSyncExternalStore(
    (cb) => {
      const fromOtherTab = (e: StorageEvent) => {
        if (e.key !== KEY) return;
        all = null;
        mine = null;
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

/** Take back something that hasn't been sent yet. Returns it, for Undo; null if it's already gone. */
export async function takeBack(clientRequestId: string): Promise<OutboxItem | null> {
  const item = outboxItems().find((i) => (i.json as { client_request_id?: string }).client_request_id === clientRequestId) ?? null;
  if (item) await write(without(item.id));
  return item;
}
export const putBack = (item: OutboxItem) => write([...without(item.id), item]);

const isOffline = () => typeof navigator !== "undefined" && !navigator.onLine;
const isNetworkError = (e: unknown) => e instanceof ApiError && (e.code === "offline" || e.code === "network");

/** POST now, or keep it for later when there's no connection. */
export async function postOrQueue<T>(path: string, json: { client_request_id: string } & Record<string, unknown>, opts: { label: string }): Promise<{ queued: false; data: T } | { queued: true }> {
  const enqueue = async () => {
    const item: OutboxItem = { id: crypto.randomUUID(), userId: owner ?? undefined, path, json: { time: timeNow(), ...JSON.parse(JSON.stringify(json)) }, label: opts.label, createdAt: new Date().toISOString(), attempts: 0 };
    try {
      await write([...everything(), item]);
    } catch {
      // Never say "saved" when it isn't.
      void write(without(item.id)).catch(() => undefined);
      throw new ApiError(0, "not_saved", "Couldn't save this on your iPhone. Please try again.");
    }
    return { queued: true as const };
  };
  if (isOffline()) return enqueue();
  try {
    return { queued: false, data: await api<T>(path, { method: "POST", json }) };
  } catch (e) {
    if (isNetworkError(e)) return enqueue();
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
    const sender = owner;
    for (const item of [...outboxItems()]) {
      if (owner !== sender) break; // someone signed out meanwhile
      try {
        await api(item.path, { method: "POST", json: item.json });
        sent++;
        await write(without(item.id)).catch(() => undefined);
      } catch (e) {
        if (isNetworkError(e) || (e instanceof ApiError && (e.status >= 500 || [401, 403, 408, 429].includes(e.status)))) {
          await write(everything().map((x) => (x.id === item.id ? { ...x, attempts: x.attempts + 1 } : x))).catch(() => undefined);
          break; // try again later
        }
        // Rejected for good (e.g. the meal it copies was deleted): drop it and say so.
        failed.push(item.label);
        await write(without(item.id)).catch(() => undefined);
      }
    }
  } finally {
    flushing = false;
  }
  return { sent, failed };
}
