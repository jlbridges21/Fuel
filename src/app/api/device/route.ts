import { z } from "zod";
import { handler, ok, parseJson, requireUser } from "@/lib/api";
import { issueDeviceKey, revokeDeviceKey } from "@/lib/device";

/** The iPhone app asks for its key once after sign-in. Needs a real sign-in; a device key can't make another. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const { label } = await parseJson(req, z.object({ label: z.string().max(60).optional() }));
  return ok({ key: await issueDeviceKey(profile.id, label ?? null) });
});

/** Sign-out. Holding the key is enough to end it, so this works even when the session is already gone. */
export const DELETE = handler(async (req: Request) => {
  const { key } = await parseJson(req, z.object({ key: z.string().startsWith("pek_").max(100) }));
  await revokeDeviceKey(key);
  return ok({ revoked: true });
});
