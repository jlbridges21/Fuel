import "server-only";
import { toCsv } from "../csv";

/** Download response for Owner CSV exports (formula-injection safe via toCsv). */
export function csvResponse(filename: string, headers: string[], rows: unknown[][]): Response {
  const safe = filename.replace(/[^a-z0-9._-]+/gi, "-").slice(0, 80) || "export";
  return new Response(toCsv(headers, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safe}${safe.endsWith(".csv") ? "" : ".csv"}"`,
      "Cache-Control": "no-store",
    },
  });
}

/** True when the request asks for CSV (?format=csv). */
export function wantsCsv(req: Request): boolean {
  return new URL(req.url).searchParams.get("format") === "csv";
}
