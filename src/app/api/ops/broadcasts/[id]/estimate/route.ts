import { handler, ok } from "@/lib/api";
import { requireOwner } from "@/lib/ops/auth";
import { broadcastProblems, estimateBroadcast, loadBroadcast } from "@/lib/ops/messaging/broadcasts";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** Who would get this broadcast right now, and who is excluded (counts only). */
export const GET = handler(async (_req: Request, { params }: Ctx) => {
  await requireOwner();
  const { id } = await params;
  const b = await loadBroadcast(id);
  const [estimate, problems] = await Promise.all([estimateBroadcast(b), broadcastProblems(b)]);
  return ok({
    recipients: estimate.recipients,
    segmentTotal: estimate.segmentTotal,
    excluded: estimate.excluded,
    excludedTotal: estimate.excludedTotal,
    problems,
  });
});
