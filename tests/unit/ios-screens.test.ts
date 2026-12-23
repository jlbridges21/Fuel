import { beforeEach, describe, expect, it, vi } from "vitest";

const said: { text: string; opts?: { action?: { label: string; onClick: () => void } } }[] = [];
vi.mock("sonner", () => {
  const toast = Object.assign((text: string, opts?: never) => said.push({ text, opts }), {
    error: (text: string, opts?: never) => said.push({ text: `error: ${text}`, opts }),
    dismiss: () => undefined,
  });
  return { toast };
});

import { scanCopy } from "@/components/home/scan-cards";
import { ApiError } from "@/lib/client/api";
import { signOutWarning } from "@/lib/client/sign-out";
import { deleteWithUndo } from "@/lib/client/undo";
import { mergeScans, openIds, type LocalScan } from "@/lib/native/scans";
import { moveKind } from "@/lib/native/shell";
import type { ScanView } from "@/lib/scan-types";

const server = (o: Partial<ScanView>): ScanView => ({ id: "a", kind: "photo", status: "processing", local_date: "2026-12-23", captured_at: "2026-12-23T18:00:00Z", description: null, photo_url: "https://cloud/a.jpg", code: null, message: null, questions: [], entry_id: null, ...o });
const local = (o: Partial<LocalScan>): LocalScan => ({ id: "a", kind: "photo", state: "waiting", local_date: "2026-12-23", captured_at: "2026-12-23T18:00:00Z", photo: "file:a.jpg", trying: 0, ...o }) as LocalScan;

describe("one card per scan", () => {
  it("shows a scan known to both the phone and the server once, with the phone's photo", () => {
    const cards = mergeScans([local({ state: "sent" })], [server({})]);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ status: "processing", photo: "file:a.jpg", local: true });
  });
  it("keeps an unsent photo, newest first, and drops canceled ones", () => {
    const cards = mergeScans([local({ id: "b", captured_at: "2026-12-23T19:00:00Z" })], [server({}), server({ id: "c", status: "canceled" })]);
    expect(cards.map((c) => [c.id, c.status])).toEqual([["b", "waiting"], ["a", "processing"]]);
  });
  it("keeps asking about scans that aren't settled, once each", () => {
    expect(openIds([local({ state: "sent" }), local({ id: "w" })], [server({}), server({ id: "d", status: "done" })])).toEqual(["a"]);
  });
});

describe("every outcome has a next step", () => {
  const copy = (o: Partial<Parameters<typeof scanCopy>[0]>, online = true) => scanCopy({ status: "failed", code: null, message: null, kind: "photo", trying: 0, ...o }, online);
  it.each(["ai_consent", "ai_trial_ended", "ai_budget", "ai_disabled", "bad_photo", "anything else"])("%s", (code) => expect(copy({ code }).steps.length).toBeGreaterThan(0));
  it("no food, on a plate and on a label", () => {
    expect(copy({ status: "no_food" }).steps).toEqual(["describe", "retake"]);
    expect(copy({ status: "no_food", kind: "label" }).title).toMatch(/label/);
  });
  it("says a failed scan was free", () => expect(copy({}).body).toMatch(/didn't use up a scan/));
  it("offline: saved, not failed", () => expect(copy({ status: "waiting" }, false)).toMatchObject({ title: "Waiting for a connection", steps: ["describe"] }));
  it("a weak connection says so instead of spinning forever", () => {
    expect(copy({ status: "waiting" }).busy).toBe(true);
    expect(copy({ status: "waiting", trying: 2 })).toMatchObject({ title: "Still trying to send", steps: ["retry", "describe"] });
  });
});

describe("moving between screens", () => {
  it("knows a tab switch from a step in or back", () => {
    expect(moveKind(null, { path: "/", depth: 0 })).toBe("none");
    expect(moveKind({ path: "/", depth: 0 }, { path: "/coach", depth: 0 })).toBe("tab");
    expect(moveKind({ path: "/profile", depth: 0 }, { path: "/profile/goals", depth: 1 })).toBe("push");
    expect(moveKind({ path: "/profile/goals", depth: 1 }, { path: "/profile", depth: 0 })).toBe("pop");
  });
});

describe("signing out with unsent things", () => {
  it("says exactly what would be lost, or nothing", () => {
    expect(signOutWarning(0, 0)).toBeNull();
    expect(signOutWarning(0, 1)).toBe("1 photo or scan hasn't been sent yet and will be lost. Sign out anyway?");
    expect(signOutWarning(2, 3)).toMatch(/^3 photos or scans and 2 items you logged offline haven't/);
  });
});

describe("delete with Undo", () => {
  beforeEach(() => {
    said.length = 0;
    vi.useFakeTimers();
  });
  const setup = (remove: () => Promise<unknown>, restore: () => Promise<unknown> = async () => undefined) => {
    const log: string[] = [];
    const done = deleteWithUndo({
      label: "Water deleted",
      hide: () => (log.push("hidden"), () => log.push("shown")),
      remove: async () => (await remove(), log.push("deleted")),
      restore: async () => (await restore(), log.push("restored")),
    });
    return { log, done, undo: () => said[0].opts!.action!.onClick() };
  };
  it("shows the item again at once, but restores only after a slow delete lands", async () => {
    const { log, undo } = setup(() => new Promise((r) => setTimeout(r, 5000)));
    undo();
    undo();
    expect(log).toEqual(["hidden", "shown"]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(log).toEqual(["hidden", "shown", "deleted", "restored"]);
  });
  it("keeps trying to restore through a lost connection", async () => {
    let tries = 0;
    const { log, undo } = setup(async () => undefined, async () => {
      if (++tries < 3) throw new TypeError("Load failed");
    });
    undo();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tries).toBe(3);
    expect(log.at(-1)).toBe("restored");
  });
  it("puts the item back when the server refuses the delete", async () => {
    const { log, done } = setup(async () => {
      throw new ApiError(403, "forbidden", "Not allowed");
    });
    expect(await done).toBe(false);
    expect(log).toEqual(["hidden", "shown"]);
    expect(said.at(-1)!.text).toMatch(/^error/);
  });
});
