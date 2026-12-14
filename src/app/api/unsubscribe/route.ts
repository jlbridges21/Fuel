import { NextResponse } from "next/server";
import { z } from "zod";
import { setMarketingOptIn } from "@/lib/ops/messaging/preferences";
import { readToken } from "@/lib/ops/messaging/tokens";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * GET  → the unsubscribe page (link clicks).
 * POST → RFC 8058 one-click unsubscribe (mail clients POST
 *        "List-Unsubscribe=One-Click" to the URL with ?t=), or the page's own
 *        JSON {t, action: "unsubscribe" | "resubscribe"}. No login needed.
 */
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  return NextResponse.redirect(new URL(`/unsubscribe?t=${encodeURIComponent(t)}`, url.origin), 303);
}

const bodySchema = z.object({ t: z.string().max(1000).optional(), action: z.enum(["unsubscribe", "resubscribe"]).default("unsubscribe") });

export async function POST(req: Request) {
  const url = new URL(req.url);
  let token = url.searchParams.get("t");
  let action: "unsubscribe" | "resubscribe" = "unsubscribe";
  let source = "one_click";
  const type = req.headers.get("content-type") ?? "";
  const raw = (await req.text().catch(() => "")).slice(0, 5000);
  if (type.includes("application/json")) {
    const parsed = bodySchema.safeParse((() => {
      try {
        return JSON.parse(raw || "{}");
      } catch {
        return null;
      }
    })());
    if (!parsed.success) return json({ error: "Invalid request." }, 400);
    token = parsed.data.t ?? token;
    action = parsed.data.action;
    source = "link";
  }
  const payload = readToken(token, "u");
  if (!payload) return json({ error: "This link is invalid. Open the latest email from us and try again." }, 400);
  const { data: profile } = await createAdminClient().from("profiles").select("id").eq("id", payload.u).maybeSingle();
  if (!profile) return json({ error: "This account no longer exists." }, 404);
  try {
    const res = await setMarketingOptIn(payload.u, action === "resubscribe", source, payload.m ?? null);
    return json({ ok: true, subscribed: res.optIn });
  } catch {
    return json({ error: "Couldn't save your preference. Please try again." }, 500);
  }
}
