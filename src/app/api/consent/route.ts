import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { aiConsent, AI_CONSENT_VERSION, recordConsent } from "@/lib/consent";
import { TERMS_VERSION } from "@/lib/consent-info";

const schema = z.object({
  kind: z.enum(["ai_processing", "terms"]),
  granted: z.boolean(),
  /** The version of the text the person actually saw. */
  version: z.string().max(40),
  source: z.enum(["web", "ios"]).default("web"),
});

export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const body = await parseJson(req, schema);
  const current = body.kind === "terms" ? TERMS_VERSION : AI_CONSENT_VERSION;
  // Saying no is always recorded; saying yes only counts for the current text.
  if (body.granted && body.version !== current) throw new HttpError(409, "consent_changed", "This text was updated. Please close the app, open it again and read the new version.");
  await recordConsent(profile.id, body.kind, body.granted, body.source);
  return ok({ consent: await aiConsent(profile.id) });
});
