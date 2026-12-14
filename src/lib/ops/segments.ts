import "server-only";
import { HttpError } from "../api";
import { createAdminClient } from "../supabase/server";
import { ruleGroupSchema, segmentRuleProblems, type RuleGroup } from "./conditions";

/**
 * Server helpers for saved segments. Rules use the shared grammar in
 * ./conditions and compile to parameterised SQL in public.ops_rule_sql.
 * Call only after requireStaff()/requireOwner() (they use the service role).
 */

export interface SavedSegment {
  id: string;
  name: string;
  description: string | null;
  rules: RuleGroup;
  seed_key: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** A user_facts row as returned by the segment functions (aggregates only). */
export type FactsRow = Record<string, unknown> & { user_id: string; email: string; display_name: string | null; plan: string; created_at: string };

/**
 * Parse + check rules for use as a segment. Throws HttpError 400 with a
 * friendly message when the shape is wrong or a condition is incomplete.
 */
export function validateRules(rules: unknown): RuleGroup {
  const parsed = ruleGroupSchema.safeParse(rules);
  if (!parsed.success) throw new HttpError(400, "invalid_rules", "Those rules aren't valid. Check each condition.");
  const problems = segmentRuleProblems(parsed.data);
  if (problems.length) throw new HttpError(400, "invalid_rules", problems[0]);
  return parsed.data;
}

/** Map the SQL compiler's invalid-parameter errors (22023, bad casts 22P02/22007/22008) to a 400. */
export function sqlRuleError(error: { code?: string; message?: string } | null): never {
  const code = error?.code ?? "";
  if (code === "22023" || code === "22P02" || code === "22007" || code === "22008") {
    throw new HttpError(400, "invalid_rules", error?.message || "Those rules aren't valid.");
  }
  if (code === "42P01" || code === "42883") throw new HttpError(503, "not_migrated", "The admin database migration hasn't been run yet.");
  const err = new Error(error?.message ?? "Segment query failed") as Error & { code?: string };
  err.code = code;
  throw err;
}

/** Number of users matching validated rules (against public.user_facts). */
export async function countSegment(rules: RuleGroup): Promise<number> {
  const { data, error } = await createAdminClient().rpc("ops_segment_count", { p_rules: rules });
  if (error) sqlRuleError(error);
  return Number(data ?? 0);
}

/** Members, newest sign-ups first. `limit` ≤ 1000 per call; use `offset` to page. */
export async function segmentMembers(rules: RuleGroup, limit = 50, offset = 0): Promise<FactsRow[]> {
  const { data, error } = await createAdminClient().rpc("ops_segment_members", { p_rules: rules, p_limit: Math.min(Math.max(limit, 1), 1000), p_offset: Math.max(offset, 0) });
  if (error) sqlRuleError(error);
  return (data ?? []) as FactsRow[];
}

/**
 * One page of member ids in stable user_id order. Pass the last id of the
 * previous page as `after` (null for the first page). Fewer than `limit` ids
 * returned = done.
 */
export async function segmentMemberIds(rules: RuleGroup, after: string | null = null, limit = 500): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc("ops_segment_member_ids", { p_rules: rules, p_after: after, p_limit: Math.min(Math.max(limit, 1), 1000) });
  if (error) sqlRuleError(error);
  return ((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);
}

/** Every member id (pages internally). Stops at `max` as a safety valve. */
export async function allSegmentMemberIds(rules: RuleGroup, max = 200_000): Promise<string[]> {
  const out: string[] = [];
  let after: string | null = null;
  while (out.length < max) {
    const page = await segmentMemberIds(rules, after, 1000);
    out.push(...page);
    if (page.length < 1000) break;
    after = page[page.length - 1];
  }
  return out;
}

/** Load a saved segment (null when it doesn't exist). */
export async function getSegment(id: string): Promise<SavedSegment | null> {
  const { data, error } = await createAdminClient().from("saved_segments").select("*").eq("id", id).maybeSingle();
  if (error) sqlRuleError(error);
  return (data as SavedSegment | null) ?? null;
}

/** All saved segments (id + name), for pickers. */
export async function listSegmentNames(): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await createAdminClient().from("saved_segments").select("id, name").order("name");
  if (error) sqlRuleError(error);
  return (data ?? []) as Array<{ id: string; name: string }>;
}
