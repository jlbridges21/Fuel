import { z } from "zod";
import { check, handler, HttpError, isoDate, ok, parseJson } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { createAdminClient } from "@/lib/supabase/server";

const COLUMNS = "id, spend_date, channel, amount_usd, notes, created_at";

/** Marketing spend rows (Owner only), newest first, plus totals by channel. */
export const GET = handler(async () => {
  await requireOwner();
  const rows = check(await createAdminClient().from("marketing_spend").select(COLUMNS).order("spend_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000));
  const totals = new Map<string, number>();
  for (const r of rows ?? []) totals.set(r.channel, (totals.get(r.channel) ?? 0) + Number(r.amount_usd));
  return ok({
    rows: (rows ?? []).map((r) => ({ ...r, amount_usd: Number(r.amount_usd) })),
    totals: [...totals.entries()].map(([channel, amountUsd]) => ({ channel, amountUsd })).sort((a, b) => b.amountUsd - a.amountUsd),
  });
});

const bodySchema = z.object({
  spend_date: isoDate,
  channel: z
    .string()
    .trim()
    .min(1, "Enter a channel.")
    .max(100)
    .transform((s) => s.toLowerCase()),
  amount_usd: z.number().finite().min(0).max(10_000_000),
  notes: z.string().trim().max(500).optional().nullable(),
});

/** Add a spend row. Audited. */
export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, bodySchema, 5_000);
  const row = check(
    await createAdminClient()
      .from("marketing_spend")
      .insert({ ...body, amount_usd: Math.round(body.amount_usd * 100) / 100, notes: body.notes || null, created_by: ctx.profile.id })
      .select(COLUMNS)
      .single(),
  );
  if (!row) throw new HttpError(500, "insert_failed", "Couldn't save the row.");
  await audit(ctx, { action: "spend.create", targetType: "marketing_spend", targetId: row.id, after: row }, req);
  return ok({ row: { ...row, amount_usd: Number(row.amount_usd) } });
});
