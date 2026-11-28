import { aiErrorResponse } from "@/lib/ai/errors";
import { loadSettings, runTranscription } from "@/lib/ai/run";
import { handler, HttpError, ok, requireUser } from "@/lib/api";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024; // stays under Vercel's request body limit

/** Short voice recording → text. Audio is processed in memory and never stored. */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUser();
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new HttpError(413, "too_large", "Recording is too long.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("audio");
  const duration = Number(form?.get("duration") ?? 0);
  if (!(file instanceof Blob) || file.size === 0) throw new HttpError(400, "no_audio", "No audio received.");
  if (file.size > MAX_BYTES) throw new HttpError(413, "too_large", "Recording is too long.");
  const type = file.type || "audio/webm";
  if (!/^audio\/(webm|mp4|m4a|x-m4a|aac|mpeg|ogg|wav)/.test(type)) throw new HttpError(415, "bad_type", "Unsupported audio format.");
  const settings = await loadSettings();
  const seconds = Math.min(Math.max(duration || 1, 1), settings.limits.maxRecordingSeconds + 5);
  try {
    const text = await runTranscription(profile.id, Buffer.from(await file.arrayBuffer()), type, seconds);
    return ok({ text });
  } catch (e) {
    return aiErrorResponse(e);
  }
});
