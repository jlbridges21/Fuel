/**
 * Privacy allow-list marker (see tests/unit/ops-privacy.test.ts).
 *
 * The admin platform never reads individual health data. Any number derived
 * from health tables (meal counts, last-active timestamps) is computed inside
 * SQL functions in supabase/migrations (ops_compute_user_facts, the meal_logged
 * trigger) and reaches admin code only as counts and timestamps through
 * public.user_facts and public.events.
 *
 * This is the only file under src/app/ops, src/app/api/ops and src/lib/ops
 * allowed to mention those table names, and it deliberately doesn't.
 */
export {};
