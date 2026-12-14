import { NextResponse } from "next/server";
import { z } from "zod";
import { track } from "@/lib/events";
import { CANCEL_COMMENT_MAX, CANCEL_COMMENT_STORED_MAX, CANCEL_REASON_VALUES } from "@/lib/ops/messaging/cancel-reasons";
import { readToken } from "@/lib/ops/messaging/tokens";
import { createAdminClient } from "@/lib/supabase/server";

/** One-question cancellation survey (signed link, no login). Stores event cancellation_reason. */
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

const bodySchema = z.object({
  t: z.string().min(1).max(1000),
  reason: z.enum(CANCEL_REASON_VALUES),
  comment: z.string().max(CANCEL_COMMENT_MAX, `Keep the comment under ${CANCEL_COMMENT_MAX} characters.`).optional().default(""),
});

export async function POST(req: Request) {
  const raw = (await req.text().catch(() => "")).slice(0, 5000);
  let parsedJson: unknown = null;
  try {
    parsedJson = JSON.parse(raw || "{}");
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = bodySchema.safeParse(parsedJson);
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Pick an answer." }, 400);
  const payload = readToken(parsed.data.t, "c");
  if (!payload) return json({ error: "This link is invalid." }, 400);
  const { data: profile } = await createAdminClient().from("profiles").select("id").eq("id", payload.u).maybeSingle();
  if (!profile) return json({ error: "This account no longer exists." }, 404);
  const comment = parsed.data.comment.trim();
  const stored = await track(
    payload.u,
    "cancellation_reason",
    {
      reason: parsed.data.reason,
      comment_len: comment.length,
      ...(comment && comment.length <= CANCEL_COMMENT_STORED_MAX ? { comment } : {}),
    },
    { source: "server", dedupeKey: `cancellation_reason:${payload.u}:${payload.i ?? 0}` },
  );
  return json({ ok: true, alreadyAnswered: !stored });
}
