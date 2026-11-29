import { invalidateSettingsCache, loadSettings } from "@/lib/ai/run";
import { appSettingsSchema, SUPPORTED_MODELS } from "@/lib/ai/settings";
import { handler, HttpError, ok, parseJson, requireAdmin } from "@/lib/api";
import { integrations, serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";

function mask(key: string | undefined) {
  return key ? `••••${key.slice(-4)}` : null;
}

export const GET = handler(async () => {
  await requireAdmin();
  return ok({
    settings: await loadSettings(true),
    supportedModels: SUPPORTED_MODELS,
    providers: {
      anthropic: { configured: integrations.anthropic, key: mask(serverEnv.anthropicKey) },
      openai: { configured: integrations.openai, key: mask(serverEnv.openaiKey) },
    },
    usda: { configured: Boolean(serverEnv.usdaKey), key: mask(serverEnv.usdaKey) },
    push: { configured: integrations.push },
    cron: { configured: Boolean(serverEnv.cronSecret) },
  });
});

export const PUT = handler(async (req: Request) => {
  const { profile } = await requireAdmin();
  const settings = await parseJson(req, appSettingsSchema);
  // Only allow supported model/provider/capability combinations.
  for (const [feature, ref] of Object.entries(settings.models)) {
    const m = SUPPORTED_MODELS.find((s) => s.model === ref.model && s.provider === ref.provider);
    if (!m) throw new HttpError(400, "unsupported_model", `Unsupported model for ${feature}.`);
    if (feature === "transcription" && !m.transcription) throw new HttpError(400, "unsupported_model", "Transcription needs a transcription model.");
    if ((feature === "photo" || feature === "label" || feature === "run_screenshot") && !m.vision) throw new HttpError(400, "unsupported_model", `${feature} needs a vision model.`);
    if (feature !== "transcription" && !m.text) throw new HttpError(400, "unsupported_model", `${feature} needs a text model.`);
  }
  const { error } = await createAdminClient().from("app_settings").upsert({ id: 1, settings, updated_at: new Date().toISOString(), updated_by: profile.id });
  if (error) throw error;
  invalidateSettingsCache();
  return ok({ settings: await loadSettings(true) });
});
