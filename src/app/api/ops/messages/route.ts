import { z } from "zod";
import { HttpError, check, handler, ok, parseQuery } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireStaff } from "@/lib/ops/auth";
import { csvResponse, wantsCsv } from "@/lib/ops/http";
import type { MessageRow } from "@/lib/ops/messaging/stats";
import { opsRangeSchema, resolveOpsRange } from "@/lib/ops/range";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const CSV_MAX = 50_000;

const schema = opsRangeSchema.extend({
  channel: z.enum(["email", "push"]).optional(),
  status: z.enum(["queued", "sent", "delivered", "opened", "clicked", "bounced", "complained", "failed", "skipped"]).optional(),
  category: z.enum(["marketing", "transactional", "test", "admin"]).optional(),
  flow: z.string().uuid().optional(),
  broadcast: z.string().uuid().optional(),
  template: z.string().uuid().optional(),
  user: z.string().trim().max(320).optional(),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
  format: z.string().optional(),
});

const COLUMNS =
  "id, created_at, channel, category, status, skip_reason, error, to_email, subject, user_id, flow_id, node_id, broadcast_id, template_id, sent_at, delivered_at, opened_at, clicked_at, bounced_at, unsubscribed_at";

/** Message log (Staff). ?format=csv = Owner-only export, audited. */
export const GET = handler(async (req: Request) => {
  const ctx = await requireStaff();
  const q = parseQuery(req.url, schema);
  const range = resolveOpsRange(q);
  const admin = createAdminClient();

  let userId: string | null = null;
  let userEmail: string | null = null;
  if (q.user) {
    if (z.string().uuid().safeParse(q.user).success) userId = q.user;
    else userEmail = q.user.toLowerCase();
  }

  const build = (cols: string, count = false) => {
    let b = admin.from("message_log").select(cols, count ? { count: "exact" } : undefined).gte("created_at", range.start).lt("created_at", range.end);
    if (q.channel) b = b.eq("channel", q.channel);
    if (q.status) b = b.eq("status", q.status);
    if (q.category) b = b.eq("category", q.category);
    if (q.flow) b = b.eq("flow_id", q.flow);
    if (q.broadcast) b = b.eq("broadcast_id", q.broadcast);
    if (q.template) b = b.eq("template_id", q.template);
    if (userId) b = b.eq("user_id", userId);
    if (userEmail) b = b.eq("to_email", userEmail);
    return b.order("created_at", { ascending: false });
  };

  if (wantsCsv(req)) {
    if (ctx.role !== "owner") throw new HttpError(403, "owner_only", "Only owners can export.");
    const rows: MessageRow[] = [];
    for (let from = 0; from < CSV_MAX; from += 1000) {
      const chunk = (check(await build(COLUMNS).range(from, from + 999)) ?? []) as unknown as MessageRow[];
      rows.push(...chunk);
      if (chunk.length < 1000) break;
    }
    await audit(ctx, { action: "export.message_log", targetType: "message_log", after: { rows: rows.length, range: range.label, filters: { channel: q.channel, status: q.status, flow: q.flow, broadcast: q.broadcast } } }, req);
    return csvResponse(
      `message-log-${range.start.slice(0, 10)}`,
      ["id", "created_at", "channel", "category", "status", "skip_reason", "error", "to_email", "subject", "user_id", "flow_id", "node_id", "broadcast_id", "template_id", "sent_at", "delivered_at", "opened_at", "clicked_at", "bounced_at", "unsubscribed_at"],
      rows.map((r) => [r.id, r.created_at, r.channel, r.category, r.status, r.skip_reason, r.error, r.to_email, r.subject, r.user_id, r.flow_id, r.node_id, r.broadcast_id, r.template_id, r.sent_at, r.delivered_at, r.opened_at, r.clicked_at, r.bounced_at, r.unsubscribed_at]),
    );
  }

  const res = await build(COLUMNS, true).range(q.page * PAGE_SIZE, q.page * PAGE_SIZE + PAGE_SIZE - 1);
  const rows = (check(res) ?? []) as unknown as MessageRow[];
  const flowIds = [...new Set(rows.map((r) => r.flow_id).filter(Boolean))] as string[];
  const bcIds = [...new Set(rows.map((r) => r.broadcast_id).filter(Boolean))] as string[];
  const [flows, bcs] = await Promise.all([
    flowIds.length ? admin.from("automation_flows").select("id, name").in("id", flowIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    bcIds.length ? admin.from("broadcasts").select("id, name").in("id", bcIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ]);
  const flowName = new Map((flows.data ?? []).map((f) => [f.id as string, f.name as string]));
  const bcName = new Map((bcs.data ?? []).map((b) => [b.id as string, b.name as string]));
  return ok({
    rows: rows.map((r) => ({ ...r, flow_name: r.flow_id ? (flowName.get(r.flow_id) ?? null) : null, broadcast_name: r.broadcast_id ? (bcName.get(r.broadcast_id) ?? null) : null })),
    total: res.count ?? rows.length,
    page: q.page,
    pageSize: PAGE_SIZE,
    range,
  });
});
