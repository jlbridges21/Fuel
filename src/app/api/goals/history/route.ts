import { check, handler, ok, requireUser } from "@/lib/api";
import { GOAL_HISTORY_RESTORABLE, goalSnapshotSchema, type GoalHistoryEntry } from "@/lib/nutrition/goal-snapshot";

/** The current targets plus the previous versions that can be restored, newest first. */
export const GET = handler(async () => {
  const { profile, supabase } = await requireUser();
  const rows = (check(
    await supabase
      .from("goal_history")
      .select("id, snapshot, reason, created_at")
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(GOAL_HISTORY_RESTORABLE + 1),
  ) ?? []) as Array<Omit<GoalHistoryEntry, "snapshot"> & { snapshot: unknown }>;
  const history: GoalHistoryEntry[] = [];
  for (const r of rows) {
    const s = goalSnapshotSchema.safeParse(r.snapshot);
    if (s.success) history.push({ ...r, snapshot: s.data });
  }
  return ok({ history });
});
