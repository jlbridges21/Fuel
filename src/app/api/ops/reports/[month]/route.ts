import { handler, HttpError, ok } from "@/lib/api";
import { audit } from "@/lib/ops/audit";
import { requireOwner, requireStaff } from "@/lib/ops/auth";
import { buildMonthlyReport } from "@/lib/ops/digests/report";
import { parseReportMonth } from "@/lib/ops/digests/report-month";
import { reportCsv } from "@/lib/ops/digests/report-shape";
import { csvResponse, wantsCsv } from "@/lib/ops/http";

/**
 * Monthly business report for a calendar month (UTC), YYYY-MM.
 * Staff may read; ?format=csv is Owner-only and audited (export.report).
 */
export const GET = handler(async (req: Request, { params }: { params: Promise<{ month: string }> }) => {
  const csv = wantsCsv(req);
  const ctx = csv ? await requireOwner() : await requireStaff();
  const { month } = await params;
  const m = parseReportMonth(month);
  if (!m) throw new HttpError(400, "invalid_month", "Use a month in the format YYYY-MM, not in the future.");
  const report = await buildMonthlyReport(m);
  if (csv) {
    const { headers, rows } = reportCsv(report);
    await audit(ctx, { action: "export.report", targetType: "report", targetId: m.key, after: { month: m.key, rows: rows.length } }, req);
    return csvResponse(`point-and-eat-report-${m.key}`, headers, rows);
  }
  return ok({ report });
});
