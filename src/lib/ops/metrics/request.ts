import "server-only";
import { z } from "zod";
import { parseQuery } from "../../api";
import { audit } from "../audit";
import { requireOwner, requireStaff, type OpsContext } from "../auth";
import { csvResponse, wantsCsv } from "../http";
import { opsRangeSchema, resolveOpsRange, type ResolvedRange } from "../range";

/**
 * Common start of every /api/ops/metrics/* GET: Staff may read, CSV export is
 * Owner-only. Returns the viewer, the parsed query and the resolved range.
 */
export async function metricsRequest<S extends z.ZodRawShape>(req: Request, extra: S = {} as S) {
  const csv = wantsCsv(req);
  const ctx = csv ? await requireOwner() : await requireStaff();
  const q = parseQuery(req.url, opsRangeSchema.extend(extra));
  const range = resolveOpsRange(q as z.infer<typeof opsRangeSchema>);
  return { ctx, q: q as z.infer<typeof opsRangeSchema> & z.infer<z.ZodObject<S>>, range, csv };
}

/** Audited Owner CSV export ("export.<name>"). */
export async function exportCsv(ctx: OpsContext, req: Request, name: string, range: ResolvedRange, headers: string[], rows: unknown[][]): Promise<Response> {
  await audit(ctx, { action: `export.${name}`, targetType: "metrics", targetId: name, after: { range: range.label, start: range.start, end: range.end, rows: rows.length } }, req);
  return csvResponse(`${name}-${range.start.slice(0, 10)}-to-${range.end.slice(0, 10)}`, headers, rows);
}
