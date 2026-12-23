import { after } from "next/server";
import { z } from "zod";
import { handler, HttpError, ok, parseJson, uuid } from "@/lib/api";
import { requireUserOrDevice } from "@/lib/device";
import { cancelScan, dueScans, getScan, pushReaches, retryScan, runScan, scanNotification, scanViews } from "@/lib/scans";
import { scanIsOpen } from "@/lib/scan-types";
import { createAdminClient } from "@/lib/supabase/server";

export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", "Invalid scan.");
  return id;
}

/** One scan. `?wait=1` holds the answer until it settles (the app's background check), for up to 45 seconds. */
export const GET = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile } = await requireUserOrDevice();
  const until = new URL(req.url).searchParams.get("wait") === "1" ? Date.now() + 45_000 : 0;
  let row = await getScan(profile.id, id);
  while (row && scanIsOpen(row) && Date.now() < until) {
    if ((await dueScans({ userId: profile.id })).includes(id)) after(() => runScan(id));
    await new Promise((r) => setTimeout(r, 1200));
    row = await getScan(profile.id, id);
  }
  if (!row) throw new HttpError(404, "not_found", "This scan no longer exists.");
  const [scan] = await scanViews([row]);
  return ok({ scan, notification: scanNotification(scan), push: await pushReaches(profile.id) });
});

const patch = z.discriminatedUnion("action", [
  z.object({ action: z.literal("retry") }),
  z.object({ action: z.literal("describe"), description: z.string().trim().min(2, "Describe what you ate.").max(1500) }),
  z.object({ action: z.literal("dismiss") }),
]);

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile } = await requireUserOrDevice();
  const body = await parseJson(req, patch);
  const row = await getScan(profile.id, id);
  if (!row) throw new HttpError(404, "not_found", "This scan no longer exists.");
  if (body.action === "dismiss") {
    await createAdminClient().from("scans").update({ dismissed_at: new Date().toISOString() }).eq("id", id).eq("user_id", profile.id);
  } else if (await retryScan(row, body.action === "describe" ? body.description : undefined)) {
    after(() => runScan(id));
  }
  return ok({ scan: (await scanViews([(await getScan(profile.id, id))!]))[0] });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const { profile } = await requireUserOrDevice();
  const row = await cancelScan(profile, id);
  return ok({ scan: row ? (await scanViews([row]))[0] : null });
});
