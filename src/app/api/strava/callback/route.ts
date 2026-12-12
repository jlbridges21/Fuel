import { after, NextResponse } from "next/server";
import { logAppError } from "@/lib/api";
import { serverEnv } from "@/lib/env";
import { backfillDays, completeAuthorization, StravaError, syncStrava } from "@/lib/health/strava";

export const maxDuration = 60;

/** Strava redirects here after the athlete approves (or cancels) access. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  // A public landing page: after the Strava app hands back on iPhone, this may open in Safari
  // (where Point & Eat isn't signed in) instead of the Home Screen app.
  const back = (q: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`/auth/strava?${new URLSearchParams(q)}`, serverEnv.appUrl || url.origin));
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  };
  try {
    const { userId } = await completeAuthorization({
      state: url.searchParams.get("state"),
      code: url.searchParams.get("code"),
      scope: url.searchParams.get("scope"),
      error: url.searchParams.get("error"),
    });
    // Import recent history without making the athlete wait on the redirect.
    after(async () => {
      try {
        await syncStrava(userId, backfillDays());
      } catch (e) {
        await logAppError("app", "Strava initial sync failed", { userId, detail: { kind: e instanceof StravaError ? e.kind : "unknown" } });
      }
    });
    return back({ connected: "1" });
  } catch (e) {
    const kind = e instanceof StravaError ? e.kind : "unexpected";
    if (!(e instanceof StravaError)) await logAppError("app", "Strava authorization failed", { detail: { kind } });
    return back({ error: kind });
  }
}
