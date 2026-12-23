import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./server";

/** Tables a person owns, and the column that says so. Anything not listed is refused. */
const OWNER: Record<string, string> = {
  profiles: "id",
  user_health_profiles: "user_id",
  nutrition_goals: "user_id",
  activity_settings: "user_id",
  daily_activity: "user_id",
  daily_activity_plans: "user_id",
  exercise_entries: "user_id",
  workout_duplicates: "user_id",
  food_entries: "user_id",
  food_entry_photos: "user_id",
  food_entry_totals: "user_id",
  user_food_preferences: "user_id",
  water_entries: "user_id",
  weight_entries: "user_id",
  daily_log_status: "user_id",
  training_calendars: "user_id",
  training_sessions: "user_id",
};

/**
 * Acts for one person without their session (background scans, widgets, Health
 * sync). It uses the service role, so row-level security doesn't apply; instead
 * every query is limited to that person's rows here, before the caller sees it.
 * `userId` must come from a verified credential or a row the server wrote.
 */
export function clientFor(userId: string): SupabaseClient {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("clientFor: bad user id");
  const admin = createAdminClient();
  const own = <T,>(rows: T, col: string): T => (Array.isArray(rows) ? (rows.map((r) => ({ ...r, [col]: userId })) as T) : ({ ...rows, [col]: userId } as T));
  const scoped = {
    from(table: string) {
      const col = OWNER[table];
      if (!col) throw new Error(`clientFor: ${table} isn't available`);
      const q = admin.from(table);
      return {
        select: (...a: Parameters<typeof q.select>) => q.select(...a).eq(col, userId),
        insert: (rows: never, ...a: never[]) => q.insert(own(rows, col), ...a),
        upsert: (rows: never, ...a: never[]) => q.upsert(own(rows, col), ...a),
        update: (row: Record<string, unknown>, ...a: never[]) => {
          const safe = { ...row };
          delete safe[col];
          return q.update(safe as never, ...a).eq(col, userId);
        },
        delete: (...a: never[]) => q.delete(...a).eq(col, userId),
      };
    },
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn !== "save_food_entry") throw new Error(`clientFor: ${fn} isn't available`);
      return admin.rpc("save_food_entry_for", { ...args, p_user_id: userId });
    },
    // Callers check that paths start with the person's own folder, as they do for the signed-in client.
    storage: admin.storage,
  };
  return scoped as unknown as SupabaseClient;
}
