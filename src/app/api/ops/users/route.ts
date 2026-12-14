import { handler, HttpError, ok, parseQuery } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireStaff } from "@/lib/ops/auth";
import { csvResponse, wantsCsv } from "@/lib/ops/http";
import { getSegment, sqlRuleError, type FactsRow } from "@/lib/ops/segments";
import { signupBounds, usersQuerySchema, type UsersQuery } from "@/lib/ops/user-actions";
import { createAdminClient } from "@/lib/supabase/server";

const CSV_COLUMNS = [
  "user_id",
  "email",
  "display_name",
  "plan",
  "subscription_status",
  "billing_period",
  "store",
  "scans_used",
  "scans_remaining",
  "trial_scan_limit",
  "created_at",
  "last_active_at",
  "days_since_last_active",
  "meals_logged_7d",
  "mrr_usd",
  "ltv_usd",
  "ai_cost_usd_total",
  "push_enabled",
  "email_marketing_opt_in",
  "email_suppressed",
  "attribution_source",
  "attribution_medium",
  "attribution_campaign",
  "timezone",
  "status",
] as const;

async function fetchPage(q: UsersQuery, rules: unknown, limit: number, offset: number): Promise<{ total: number; rows: FactsRow[] }> {
  const bounds = signupBounds(q.from, q.to);
  const { data, error } = await createAdminClient().rpc("ops_users_page", {
    p_search: q.q ?? null,
    p_plan: q.plan ?? null,
    p_subscription_status: q.subscription_status ?? null,
    p_rules: rules ?? null,
    p_signup_from: bounds.from,
    p_signup_to: bounds.to,
    p_source: q.source ?? null,
    p_sort: q.sort,
    p_dir: q.dir,
    p_limit: limit,
    p_offset: offset,
  });
  if (error) sqlRuleError(error);
  const out = (data ?? { total: 0, rows: [] }) as { total: number; rows: FactsRow[] };
  return { total: Number(out.total ?? 0), rows: out.rows ?? [] };
}

/**
 * Users list from public.user_facts (refreshed every ~10 minutes): server-side
 * search, filters, sort and paging. ?format=csv (owners, audited) exports every
 * matching row.
 */
export const GET = handler(async (req: Request) => {
  const ctx = await requireStaff();
  const q = parseQuery(req.url, usersQuerySchema);
  let rules: unknown = null;
  let segmentName: string | null = null;
  if (q.segment) {
    const seg = await getSegment(q.segment);
    if (!seg) throw new HttpError(404, "segment_not_found", "That segment no longer exists.");
    rules = seg.rules;
    segmentName = seg.name;
  }

  if (wantsCsv(req)) {
    if (ctx.role !== "owner") throw new HttpError(403, "owner_only", "Only owners can export.");
    const rows: unknown[][] = [];
    let total = 0;
    for (let offset = 0; offset < 500_000; offset += 1000) {
      const page = await fetchPage(q, rules, 1000, offset);
      total = page.total;
      for (const r of page.rows) rows.push(CSV_COLUMNS.map((c) => r[c] ?? null));
      if (page.rows.length < 1000) break;
    }
    const filters = { q: q.q, plan: q.plan, subscription_status: q.subscription_status, from: q.from, to: q.to, source: q.source, sort: q.sort, dir: q.dir };
    await audit(ctx, { action: "export.users", targetType: "users", after: { filters, segment: segmentName, rows: rows.length, total } }, req);
    return csvResponse(`users-${new Date().toISOString().slice(0, 10)}`, [...CSV_COLUMNS], rows);
  }

  const page = await fetchPage(q, rules, q.limit, (q.page - 1) * q.limit);
  const { data: state } = await createAdminClient().from("ops_state").select("updated_at").eq("key", "user_facts_refreshed").maybeSingle();
  return ok({
    total: page.total,
    page: q.page,
    limit: q.limit,
    users: page.rows,
    segment: q.segment ? { id: q.segment, name: segmentName } : null,
    factsRefreshedAt: (state?.updated_at as string | undefined) ?? null,
  });
});
