import { describe, expect, it } from "vitest";
import { planSummary } from "@/lib/plan-text";
import { PURCHASE_MESSAGES, isPaid, purchaseCode } from "@/lib/native/purchases";
import { allRows, chunks } from "@/lib/supabase/all-rows";

const sub = (over: Record<string, unknown> = {}) => ({ product_id: "com.pointandeat.app.monthly", status: "active", billing_period: "monthly", current_period_end: "2027-02-01T03:00:00Z", will_renew: true, store: "app_store", ...over }) as never;
const paid = (over?: Record<string, unknown>) => planSummary({ plan: "monthly", limit: null, remaining: null, subscription: sub(over) }, "America/New_York");

describe("what the Plan page says", () => {
  it("shows dates in the person's own time zone", () => expect(paid()).toEqual({ title: "Monthly", lines: ["Renews on January 31, 2027."] }));
  it("says when a canceled plan ends", () => expect(paid({ will_renew: false, status: "cancelled_pending" }).lines[0]).toBe("Canceled. You have your plan until January 31, 2027."));
  it("asks for a new payment method during grace", () => expect(paid({ status: "in_grace" }).lines[0]).toMatch(/payment method/));
  it("explains why someone is back on the free trial", () => {
    const back = (status: string) => planSummary({ plan: "trial", limit: 50, remaining: 0, subscription: sub({ status }) }, "UTC").lines;
    expect(back("expired")).toEqual(["Your subscription ended on February 1, 2027.", "You've used all 50 free scans."]);
    expect(back("refunded")[0]).toMatch(/refunded/);
    expect(back("billing_issue")[0]).toMatch(/couldn't renew/);
  });
  it("one scan left reads as one", () => expect(planSummary({ plan: "trial", limit: 50, remaining: 1 }, "UTC").lines[0]).toMatch(/^1 of 50 free scan left/));
  it("full access never mentions a price", () => expect(JSON.stringify(planSummary({ plan: "comp", limit: null, remaining: null }, "UTC"))).not.toMatch(/\$|renew/i));
});

describe("purchases", () => {
  it("every problem has words, and none mention other ways to pay", () => {
    for (const m of Object.values(PURCHASE_MESSAGES)) {
      expect(m.length).toBeGreaterThan(20);
      expect(m).not.toMatch(/website|web|card|online/i);
    }
    expect(purchaseCode(new Error("odd"))).toBe("failed");
  });
  it("full access isn't a paid plan", () => expect([isPaid({ plan: "comp" }), isPaid({ plan: "annual" }), isPaid(null)]).toEqual([false, true, false]));
});

describe("reading everything", () => {
  it("goes on until the last page and stops at an error", async () => {
    const all = Array.from({ length: 2300 }, (_, i) => i);
    const page = async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null });
    expect((await allRows(page)).data).toEqual(all);
    const broken = await allRows(async () => ({ data: null, error: { message: "no" } as never }));
    expect(broken.error).toBeTruthy();
  });
  it("splits long lists", () => expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]));
});
