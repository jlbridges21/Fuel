import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { listReports } from "@/lib/ops/digests/report";

/** Months that have a business report (first account's month → this month so far), newest first, with headline numbers. */
export const GET = handler(async () => {
  await requireStaff();
  return ok({ months: await listReports() });
});
