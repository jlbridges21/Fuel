import { z } from "zod";
import { handler, ok, parseJson, requireUser } from "@/lib/api";
import { syncCalendar } from "@/lib/training/server";

const schema = z.object({ force: z.boolean().default(false) });

/** Re-read the training calendar (at most every few hours unless forced). Called when the app opens. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const { force } = await parseJson(req, schema);
  return ok(await syncCalendar(profile.id, profile.timezone, { force }));
});
