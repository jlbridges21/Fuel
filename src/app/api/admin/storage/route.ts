import { runCleanup } from "@/lib/cleanup";
import { handler, ok, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

/** Storage statistics (from our own photo records) and manual cleanup. */
export const GET = handler(async () => {
  await requireAdmin();
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const [meal, progress, eligible, runs] = await Promise.all([
    admin.from("food_entry_photos").select("bytes").is("deleted_at", null).limit(100000),
    admin.from("progress_photos").select("bytes").limit(100000),
    admin.from("food_entry_photos").select("id", { count: "exact", head: true }).is("deleted_at", null).lte("expires_at", now),
    admin.from("maintenance_runs").select("*"),
  ]);
  const sum = (rows: Array<{ bytes: number | null }> | null) => (rows ?? []).reduce((s, r) => s + (r.bytes ?? 0), 0);
  return ok({
    mealPhotos: { count: meal.data?.length ?? 0, bytesKnown: sum(meal.data) },
    progressPhotos: { count: progress.data?.length ?? 0, bytesKnown: sum(progress.data) },
    eligibleForDeletion: eligible.count ?? 0,
    runs: runs.data ?? [],
    note: "Sizes are calculated from upload records (compressed photo sizes), not billed storage.",
  });
});

export const POST = handler(async () => {
  await requireAdmin();
  return ok({ result: await runCleanup() });
});
