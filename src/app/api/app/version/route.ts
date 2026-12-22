import { loadSettings } from "@/lib/ai/run";
import { handler, ok } from "@/lib/api";
import { LAUNCH } from "@/lib/site/config";

/** Public: the oldest iPhone app version allowed, and the one we'd like people on. Set in Administration. */
export const GET = handler(async () => {
  const { app } = await loadSettings();
  return ok({ ...app, storeUrl: LAUNCH.appStoreUrl });
});
