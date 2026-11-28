"use client";
/** Tiny event bus so any screen can open the global Weigh-In / Workout sheets. */
export type SheetRequest = { kind: "weigh" } | { kind: "workout"; status?: "planned" | "completed"; activity?: string } | { kind: "adjustment" };

const EVT = "fuel:open-sheet";
export function openSheet(req: SheetRequest) {
  window.dispatchEvent(new CustomEvent<SheetRequest>(EVT, { detail: req }));
}
export function onOpenSheet(cb: (r: SheetRequest) => void) {
  const h = (e: Event) => cb((e as CustomEvent<SheetRequest>).detail);
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}
