import "server-only";
import { HttpError } from "../../api";
import { createAdminClient } from "../../supabase/server";
import { findTrigger, parseGraph } from "./graph";
import { enrollInto } from "./runner";
import { parseSettings } from "./settings";

/**
 * CONTRACT — implemented by the automations module; used by User 360 actions.
 */
export interface EnrollResult {
  enrolled: boolean;
  enrollmentId?: string;
  /** Why not: "not_active", "already_enrolled", "reentry_blocked", "audience", "disabled", "no_user" … */
  reason?: string;
}

/**
 * Put a user into a flow now (manual = an owner did it from User 360 / the
 * builder; it skips the re-entry policy and audience filter but never creates
 * a second active enrollment). The flow must be active with a published version.
 */
export async function enrollUser(flowId: string, userId: string, opts: { reason: "manual" | "trigger"; triggerEventId?: number } = { reason: "manual" }): Promise<EnrollResult> {
  const admin = createAdminClient();
  const { data: flow, error } = await admin.from("automation_flows").select("id, status, published_version_id").eq("id", flowId).maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  if (!flow) throw new HttpError(404, "not_found", "Flow not found.");
  if (flow.status !== "active" || !flow.published_version_id) return { enrolled: false, reason: "not_active" };
  const { data: version } = await admin.from("automation_flow_versions").select("id, graph, settings").eq("id", flow.published_version_id).maybeSingle();
  const graph = version ? parseGraph(version.graph) : null;
  if (!version || !graph) return { enrolled: false, reason: "not_active" };
  return enrollInto(admin, { flowId, versionId: version.id, graph, settings: parseSettings(version.settings), trigger: findTrigger(graph) }, userId, opts);
}

/** End an active enrollment (status exited). No-op if it already ended. */
export async function exitEnrollment(enrollmentId: string, reason: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("automation_enrollments")
    .update({ status: "exited", exit_reason: reason.slice(0, 200), completed_at: new Date().toISOString(), next_run_at: null, waiting_for: null })
    .eq("id", enrollmentId)
    .eq("status", "active");
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
}
