import { z } from "zod";
import { aiErrorResponse } from "@/lib/ai/errors";
import { analyzeAndLog } from "@/lib/ai/meal-flow";
import { handler, ok, parseJson, requireUser } from "@/lib/api";
import { aiLogContext } from "@/lib/validation";

export const maxDuration = 60;

const schema = aiLogContext.extend({
  text: z.string().trim().min(2, "Describe what you ate.").max(1500),
  method: z.enum(["text", "voice"]).default("text"),
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, schema);
  try {
    const result = await analyzeAndLog({
      supabase,
      profile,
      ctx: body,
      method: body.method,
      feature: "text",
      description: body.text,
    });
    return ok(result);
  } catch (e) {
    return aiErrorResponse(e);
  }
});
