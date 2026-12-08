import { z } from "zod";
import { handler, ok, parseJson, requireUser } from "@/lib/api";
import { connectCalendar, disconnectCalendar } from "@/lib/training/server";

const schema = z.object({ url: z.string().trim().min(10).max(2000), provider: z.enum(["runna", "ical"]).default("runna") });

/** Connect (or replace) the training calendar feed. Reads it right away so errors show immediately. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const body = await parseJson(req, schema);
  return ok(await connectCalendar(profile, body.url, body.provider));
});

/** Disconnect: forget the link and delete every session read from it. */
export const DELETE = handler(async () => {
  const { profile } = await requireUser();
  await disconnectCalendar(profile.id);
  return ok({ disconnected: true });
});
