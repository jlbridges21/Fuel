import { z } from "zod";
import { invalidateSettingsCache } from "@/lib/ai/run";
import { handler, ok, parseJson, requireAdmin } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/server";

export const GET = handler(async () => {
  await requireAdmin();
  const { data, error } = await createAdminClient().from("ai_model_pricing").select("*").order("provider").order("model").order("effective_from", { ascending: false });
  if (error) throw error;
  return ok({ pricing: data });
});

/** Add a new price version (history is kept; past requests keep their stored price). */
export const POST = handler(async (req: Request) => {
  await requireAdmin();
  const body = await parseJson(
    req,
    z.object({
      provider: z.enum(["anthropic", "openai"]),
      model: z.string().min(1).max(80),
      input_per_mtok: z.number().min(0).max(1000),
      output_per_mtok: z.number().min(0).max(1000),
      cached_input_per_mtok: z.number().min(0).max(1000).default(0),
      audio_per_minute: z.number().min(0).max(10).default(0),
      effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      source_note: z.string().max(200).optional(),
    }),
  );
  const { data, error } = await createAdminClient().from("ai_model_pricing").upsert(body, { onConflict: "provider,model,effective_from" }).select("*").single();
  if (error) throw error;
  invalidateSettingsCache();
  return ok({ price: data });
});
