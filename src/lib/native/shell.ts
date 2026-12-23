"use client";
/**
 * Talks to the native frame around the pages (ios/App/Native/Shell): the tab
 * bar, screen transitions, the back swipe, pull to refresh and haptics.
 *
 * The browser history stays the single source of truth. Each entry remembers
 * its position and where its "root" is: arriving at a tab makes that entry a
 * root, with nothing to swipe back to, like the first screen of a native tab.
 */
import { NATIVE } from "./flag";

export const TAB_PATHS = ["/", "/progress", "/coach", "/profile"];
/** Lists worth pulling to refresh. */
const REFRESHABLE = new Set(["/", "/progress", "/profile", "/health-score", "/log/favorites", "/profile/food-memory", "/profile/integrations"]);
const ROOTS = new Set([...TAB_PATHS, "/login", "/onboarding"]);

type Handlers = { pointeat?: { postMessage: (m: unknown) => void } };
const handler = () => (typeof window === "undefined" ? undefined : (window as { webkit?: { messageHandlers?: Handlers } }).webkit?.messageHandlers?.pointeat);

/** False in browser tests, which use the web tab bar instead. */
export const hasShell = () => NATIVE && Boolean(handler());

export function tellShell(type: string, body: Record<string, unknown> = {}) {
  handler()?.postMessage({ type, ...body });
}

export const cleanPath = (p: string) => (p.length > 1 ? p.replace(/\/$/, "").replace(/\.html$/, "") : p);
export const isTab = (p: string) => TAB_PATHS.includes(p);

interface Spot {
  /** Position in the history. */
  i: number;
  /** Position of the nearest screen with nothing behind it. */
  root: number;
}
let here: Spot = { i: 0, root: 0 };
let shown: (Spot & { path: string }) | null = null;
let installed = false;

/** False on a first screen, such as one opened from a notification at launch. */
export const canGoBack = () => here.i > here.root;

/** Where each screen was scrolled to: tabs by address, everything else by position. */
const scrolls = new Map<string, number>();
const scrollKey = (path: string, i: number) => (isTab(path) ? path : `#${i}`);

/** Runs once, before the router starts, so every history entry gets a position. */
export function installHistory() {
  if (!NATIVE || installed || typeof window === "undefined") return;
  installed = true;
  const h = window.history;
  h.scrollRestoration = "manual";
  const existing = (h.state as { __pe?: Spot } | null)?.__pe;
  if (existing) here = existing;
  const wrap = (kind: "pushState" | "replaceState") => {
    const original = h[kind].bind(h);
    h[kind] = (state: unknown, unused: string, url?: string | URL | null) => {
      const path = cleanPath(new URL(url ? String(url) : location.href, location.href).pathname);
      const i = kind === "pushState" ? here.i + 1 : here.i;
      here = { i, root: ROOTS.has(path) ? i : Math.min(here.root, i) };
      original({ ...(state as object | null), __pe: here }, unused, url);
      if (kind === "pushState" && shown && shown.path === path) tellShell("position", { to: here.i, depth: here.i - here.root });
    };
  };
  wrap("pushState");
  wrap("replaceState");
  window.addEventListener("popstate", (e) => {
    here = (e.state as { __pe?: Spot } | null)?.__pe ?? { i: 0, root: 0 };
  });
  window.addEventListener("scroll", () => shown && scrolls.set(scrollKey(shown.path, shown.i), window.scrollY), { passive: true });
}

export type MoveKind = "none" | "push" | "pop" | "tab" | "replace";

export function moveKind(from: { path: string; depth: number } | null, to: { path: string; depth: number }): MoveKind {
  if (!from) return "none";
  if (isTab(from.path) && isTab(to.path)) return "tab";
  if (to.depth > from.depth) return "push";
  if (to.depth < from.depth) return "pop";
  return "replace";
}

/**
 * Call in a layout effect after the address changed: the new screen is in the
 * document but not drawn yet. Returns the scroll position it should have.
 */
export function screenChanged(path: string) {
  if (shown?.path === path && shown.i === here.i) return;
  const depth = here.i - here.root;
  const kind = moveKind(shown && { path: shown.path, depth: shown.i - shown.root }, { path, depth });
  const from = shown?.i ?? here.i;
  if (hasShell()) {
    // Pauses this page until the app has a picture of the old screen (PageChannel.swift).
    window.prompt(`pointeat:${JSON.stringify({ kind, from, to: here.i, depth, tab: isTab(path) ? path : null, refresh: REFRESHABLE.has(path), hero: path === "/" })}`);
  }
  shown = { ...here, path };
  // Positions deeper than this one are gone.
  for (const k of scrolls.keys()) if (k.startsWith("#") && Number(k.slice(1)) > here.i) scrolls.delete(k);
  const y = kind === "tab" || kind === "pop" ? (scrolls.get(scrollKey(path, here.i)) ?? 0) : 0;
  window.scrollTo(0, y);
  let frames = 0;
  const settle = () => {
    // Some content arrives a frame later; the full height has to exist before scrolling to it.
    if (y && Math.abs(window.scrollY - y) > 1 && shown?.path === path) window.scrollTo(0, y);
    if (++frames < 2) requestAnimationFrame(settle);
    else tellShell("ready");
  };
  requestAnimationFrame(settle);
}

/** Sheets and dialogs drawn by the page cover the native tab bar while they're open. */
let covers = 0;
export function coverTabBar(): () => void {
  if (!NATIVE) return () => undefined;
  covers += 1;
  tellShell("cover", { count: covers });
  let done = false;
  return () => {
    if (done) return;
    done = true;
    covers -= 1;
    tellShell("cover", { count: covers });
  };
}

export function onShell<T = Record<string, unknown>>(event: string, fn: (detail: T) => void): () => void {
  const listener = (e: Event) => fn((e as CustomEvent<T>).detail);
  window.addEventListener(`pe:${event}`, listener);
  return () => window.removeEventListener(`pe:${event}`, listener);
}
