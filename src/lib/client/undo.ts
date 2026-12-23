"use client";
import { toast } from "sonner";
import { api, ApiError, errorMessage, haptic } from "./api";

type UndoKind = "water" | "weight" | "exercise" | "favorite";
/** Puts back the very same row, with everything that belonged to it. */
export const restoreItem = (kind: UndoKind, id: string) => api("/api/undo", { method: "POST", json: { kind, id } });

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Try again while there's no answer or the server is struggling, but not after a clear no. */
async function persist(run: () => Promise<unknown>, waits = [1000, 2000, 4000, 8000, 15_000]) {
  for (let i = 0; ; i++) {
    try {
      return await run();
    } catch (e) {
      const passing = !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.status === 429;
      if (!passing || i >= waits.length) throw e;
      await pause(waits[i]);
    }
  }
}

/**
 * Delete now, with a way back. The row disappears at once and the request runs
 * behind it. Undo also works at once, and waits for a slow delete to land
 * before restoring, so the two can't overtake each other on the way.
 */
export async function deleteWithUndo(o: { label: string; description?: string; hide: () => () => void; remove: () => Promise<unknown>; restore: () => Promise<unknown>; settled?: () => void }): Promise<boolean> {
  haptic("warning");
  const show = o.hide();
  let undone = false;
  const deleted = o.remove().then(
    () => ({ ok: true as const }),
    (e: unknown) => ({ ok: false as const, e }),
  );
  const undo = async (): Promise<void> => {
    if (undone) return;
    undone = true;
    show();
    haptic("light");
    // A delete without an answer may still have happened, so restoring is always the safe thing to do.
    await deleted;
    try {
      await persist(o.restore);
    } catch (e) {
      toast.error(`Couldn't undo. ${errorMessage(e)}`, { duration: 15_000, action: { label: "Try again", onClick: () => ((undone = false), void undo()) } });
    }
    o.settled?.();
  };
  const id = toast(o.label, { description: o.description, duration: 6000, action: { label: "Undo", onClick: () => void undo() } });
  const r = await deleted;
  if (undone) return r.ok;
  if (!r.ok) {
    toast.dismiss(id);
    show();
    haptic("error");
    toast.error(errorMessage(r.e));
  }
  o.settled?.();
  return r.ok;
}
