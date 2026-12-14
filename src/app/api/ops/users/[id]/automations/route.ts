import { handler, ok } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { idParam, type IdRouteContext } from "@/lib/ops/params";
import { createAdminClient } from "@/lib/supabase/server";

/** Current and past automation enrollments for one user, with the path taken and step runs. */
export const GET = handler(async (_req: Request, routeCtx: IdRouteContext) => {
  await requireStaff();
  const id = await idParam(routeCtx, "user id");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("automation_enrollments")
    .select("id, flow_id, version_id, status, current_node, next_run_at, path, entered_at, completed_at, exit_reason")
    .eq("user_id", id)
    .order("entered_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  const rows = data ?? [];
  const flowIds = [...new Set(rows.map((r) => r.flow_id))];
  const enrollmentIds = rows.map((r) => r.id);
  const [flows, runs] = await Promise.all([
    flowIds.length ? admin.from("automation_flows").select("id, name, status").in("id", flowIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string; status: string }> }),
    enrollmentIds.length
      ? admin.from("automation_step_runs").select("enrollment_id, node_id, attempt, outcome, branch, created_at").in("enrollment_id", enrollmentIds).order("created_at").limit(1000)
      : Promise.resolve({ data: [] as Array<{ enrollment_id: string; node_id: string; attempt: number; outcome: string; branch: string | null; created_at: string }> }),
  ]);
  const flowById = new Map((flows.data ?? []).map((f) => [f.id, f]));
  const runsBy = new Map<string, Array<Record<string, unknown>>>();
  for (const r of runs.data ?? []) runsBy.set(r.enrollment_id, [...(runsBy.get(r.enrollment_id) ?? []), r]);
  return ok({
    enrollments: rows.map((r) => ({
      ...r,
      flow_name: flowById.get(r.flow_id)?.name ?? "Deleted flow",
      flow_status: flowById.get(r.flow_id)?.status ?? null,
      steps: runsBy.get(r.id) ?? [],
    })),
  });
});
