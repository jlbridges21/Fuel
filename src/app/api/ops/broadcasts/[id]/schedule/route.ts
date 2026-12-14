import { after } from "next/server";
import { z } from "zod";
import { HttpError, check, handler, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { broadcastProblems, estimateBroadcast, loadBroadcast, processDueBroadcasts } from "@/lib/ops/messaging/broadcasts";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({
  /** ISO time; omit/null = send now. */
  at: z.string().datetime({ offset: true }).nullable().optional(),
  /** Must equal the current recipient count, as a string (typed confirmation). */
  confirm: z.string().trim().max(20),
});

/** Schedule a broadcast or send it now (Owner, typed confirmation of the recipient count). */
export const POST = handler(async (req: Request, { params }: Ctx) => {
  const ctx = await requireOwner();
  const { id } = await params;
  const body = await parseJson(req, schema);
  const b = await loadBroadcast(id);
  if (b.status !== "draft" && b.status !== "scheduled") throw new HttpError(409, "locked", "This broadcast was already sent or cancelled.");
  const problems = await broadcastProblems(b);
  if (problems.length) throw new HttpError(400, problems.some((p) => p.includes("configured") || p.includes("COMPANY_POSTAL")) ? "not_configured" : "invalid", problems[0]);

  const estimate = await estimateBroadcast(b);
  if (estimate.recipients === 0) throw new HttpError(400, "no_recipients", "Nobody in this segment can receive it right now.");
  if (body.confirm !== String(estimate.recipients)) {
    throw new HttpError(409, "count_changed", `The recipient count is now ${estimate.recipients}. Type that number to confirm.`);
  }

  const now = new Date();
  const at = body.at ? new Date(body.at) : now;
  if (at.getTime() > now.getTime() + 90 * 86_400_000) throw new HttpError(400, "invalid", "Schedule within the next 90 days.");
  const sendNow = at.getTime() <= now.getTime() + 60_000;
  const row = check(
    await createAdminClient()
      .from("broadcasts")
      .update({
        status: "scheduled",
        scheduled_at: (sendNow ? now : at).toISOString(),
        recipients_count: estimate.recipients,
        excluded_count: estimate.excludedTotal,
        cursor: null,
        sent_count: 0,
      })
      .eq("id", id)
      .in("status", ["draft", "scheduled"])
      .select("*")
      .single(),
  );
  await audit(
    ctx,
    {
      action: sendNow ? "broadcast.send_now" : "broadcast.schedule",
      targetType: "broadcast",
      targetId: id,
      before: { status: b.status, scheduled_at: b.scheduled_at },
      after: { status: "scheduled", scheduled_at: row.scheduled_at, recipients: estimate.recipients, excluded: estimate.excluded, apply_caps: b.apply_caps, category: b.category },
    },
    req,
  );
  // Start right away instead of waiting for the next 5-minute cron pass.
  if (sendNow) after(() => processDueBroadcasts(Date.now() + 50_000).then(() => undefined).catch(() => undefined));
  return ok({ broadcast: row, estimate, sendNow });
});
