import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../../api";
import { validateFlow, type FlowProblem } from "./validate";

/** Shared loaders for the /api/ops/automations routes. */

export interface FlowRow {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "paused" | "archived";
  graph: unknown;
  settings: unknown;
  published_version_id: string | null;
  seed_key: string | null;
  created_at: string;
  updated_at: string;
}

export const FLOW_COLUMNS = "id, name, description, status, graph, settings, published_version_id, seed_key, created_at, updated_at";

export async function loadFlow(admin: SupabaseClient, id: string): Promise<FlowRow> {
  const { data, error } = await admin.from("automation_flows").select(FLOW_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  if (!data) throw new HttpError(404, "not_found", "Flow not found.");
  return data as FlowRow;
}

export async function referenceSets(admin: SupabaseClient): Promise<{ templateIds: Set<string>; segmentIds: Set<string>; templates: Array<{ id: string; name: string; category: string }>; segments: Array<{ id: string; name: string }> }> {
  const [t, s] = await Promise.all([
    admin.from("email_templates").select("id, name, category").eq("archived", false).limit(1000),
    admin.from("saved_segments").select("id, name").limit(1000),
  ]);
  const templates = (t.data ?? []) as Array<{ id: string; name: string; category: string }>;
  const segments = (s.data ?? []) as Array<{ id: string; name: string }>;
  return { templateIds: new Set(templates.map((x) => x.id)), segmentIds: new Set(segments.map((x) => x.id)), templates, segments };
}

export async function validateWithRefs(admin: SupabaseClient, graph: unknown, settings: unknown): Promise<FlowProblem[]> {
  const refs = await referenceSets(admin);
  return validateFlow(graph, settings, { templateIds: refs.templateIds, segmentIds: refs.segmentIds });
}

export function idParam(id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new HttpError(400, "invalid_id", "Invalid id.");
  return id;
}

export function pgError(error: { message: string; code?: string } | null): void {
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
}
