"use client";
/**
 * Saved data that lets the app open straight to the last Home, Progress and
 * meals. One protected file per user (see PointEatStore in Swift).
 */
import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from "@tanstack/react-query";
import { native } from "./native";

const NAME = "cache";
/** Raise when the shape of saved API responses changes in a way old data would break. */
const SCHEMA = 1;
const MAX_AGE_MS = 30 * 86_400_000;
const MAX_CHARS = 4_000_000;

/** What is saved, and how many of each (newest first). Everything else, including coach chats, stays in memory only. */
const KEEP: Record<string, number> = {
  me: 1,
  day: 21,
  progress: 4,
  entry: 60,
  recent: 1,
  favorites: 1,
  suggestions: 1,
  weights: 1,
  measurements: 1,
  "health-score": 4,
  "health-status": 1,
  achievements: 2,
  "activity-history": 2,
  "weekly-summary": 1,
  notif: 1,
  training: 1,
};

export function selectForSaving(queries: Query[]): Set<string> {
  const byKind = new Map<string, Query[]>();
  for (const q of queries) {
    const kind = String(q.queryKey[0]);
    if (!(kind in KEEP) || q.state.data === undefined) continue;
    byKind.set(kind, [...(byKind.get(kind) ?? []), q]);
  }
  const keep = new Set<string>();
  for (const [kind, list] of byKind) {
    list.sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
    for (const q of list.slice(0, KEEP[kind])) keep.add(q.queryHash);
  }
  return keep;
}

export function snapshotForSaving(client: QueryClient, userId: string): string {
  const keep = selectForSaving(client.getQueryCache().getAll());
  const state = dehydrate(client, { shouldDehydrateMutation: () => false, shouldDehydrateQuery: (q) => keep.has(q.queryHash) });
  // A failed quiet refresh leaves good data behind; save it as good data.
  for (const q of state.queries) q.state = { ...q.state, status: "success", fetchStatus: "idle", error: null, fetchFailureCount: 0, fetchFailureReason: null };
  return JSON.stringify({ schema: SCHEMA, userId, savedAt: Date.now(), state });
}

export function restoreSaved(client: QueryClient, userId: string, raw: string | null): boolean {
  if (!raw) return false;
  try {
    const saved = JSON.parse(raw) as { schema: number; userId: string; savedAt: number; state: DehydratedState };
    if (saved.schema !== SCHEMA || saved.userId !== userId || Date.now() - saved.savedAt > MAX_AGE_MS) return false;
    // Shown at once, but always refreshed: it may be seconds old and still miss the last change.
    // Back-dated rather than marked invalid, because keepSaved needs to notice the next invalidation.
    for (const q of saved.state.queries) q.state = { ...q.state, dataUpdatedAt: q.state.dataUpdatedAt - 3_600_000 };
    hydrate(client, saved.state);
    return true;
  } catch {
    return false;
  }
}

export async function loadSavedData(client: QueryClient, userId: string): Promise<boolean> {
  try {
    const { Store } = await native();
    return restoreSaved(client, userId, (await Store.read({ user: userId, name: NAME })).value);
  } catch {
    return false; // unreadable: start fresh from the server
  }
}

let active: { userId: string; stop: () => Promise<void> } | null = null;

/** Keeps the saved copy current while the app is open. Returns a stop function. */
export function keepSaved(client: QueryClient, userId: string): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let writing: Promise<void> = Promise.resolve();
  const save = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (stopped) return;
    writing = writing.then(async () => {
      if (stopped) return;
      const value = snapshotForSaving(client, userId);
      if (value.length > MAX_CHARS) return;
      try {
        await (await native()).Store.write({ user: userId, name: NAME, value });
      } catch {
        /* the iPhone is locked or full; the next change tries again */
      }
    });
  };
  const unsubscribe = client.getQueryCache().subscribe((e) => {
    // Logging food marks the day out of date while Home isn't on screen. Fetch it now,
    // so closing the app straight away doesn't save a Home without that food.
    if (e.type === "updated" && e.action.type === "invalidate" && e.query.queryKey[0] === "day" && !e.query.isActive() && e.query.options.queryFn)
      void client.refetchQueries({ queryKey: e.query.queryKey, exact: true, type: "inactive" }).catch(() => undefined);
    if (e.type === "updated" && e.action.type === "success") timer ??= setTimeout(save, 1000);
  });
  const onHide = () => document.visibilityState === "hidden" && save();
  document.addEventListener("visibilitychange", onHide);
  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
    document.removeEventListener("visibilitychange", onHide);
    return writing;
  };
  active = { userId, stop };
  return () => void stop();
}

/** Deletes everything saved for this user, after any write in progress so it can't come back. */
export async function eraseSavedData(userId: string): Promise<void> {
  if (active?.userId === userId) await active.stop();
  await (await native()).Store.eraseUser({ user: userId });
}
