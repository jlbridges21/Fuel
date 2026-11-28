import { z } from "zod";
import { check, handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { isoDateStr } from "@/lib/validation";

/** Progress photos: private bucket, never sent to AI, never auto-deleted. */
export const GET = handler(async () => {
  const { supabase } = await requireUser();
  const rows = check(await supabase.from("progress_photos").select("*").order("taken_on", { ascending: false }).limit(200)) ?? [];
  const paths = rows.map((r: { storage_path: string }) => r.storage_path);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from("progress-photos").createSignedUrls(paths, 60 * 30);
    for (const d of data ?? []) if (d.path && d.signedUrl) urls.set(d.path, d.signedUrl);
  }
  return ok({ photos: rows.map((r: { storage_path: string }) => ({ ...r, url: urls.get(r.storage_path) ?? null })) });
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ path: z.string().min(5).max(200), view: z.enum(["front", "side", "back", "other"]), taken_on: isoDateStr, note: z.string().max(500).nullable().optional(), bytes: z.number().int().positive().max(6_000_000).optional() }));
  if (!body.path.startsWith(`${profile.id}/`) || body.path.includes("..")) throw new HttpError(403, "forbidden", "Invalid photo.");
  const photo = check(
    await supabase.from("progress_photos").insert({ user_id: profile.id, storage_path: body.path, view: body.view, taken_on: body.taken_on, note: body.note ?? null, bytes: body.bytes ?? null }).select("*").single(),
  );
  return ok({ photo });
});
