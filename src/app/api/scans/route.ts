import { after } from "next/server";
import { z } from "zod";
import { loadSettings } from "@/lib/ai/run";
import { handler, HttpError, ok } from "@/lib/api";
import { isValidTimeZone } from "@/lib/dates";
import { requireUserOrDevice } from "@/lib/device";
import { dueScans, getScan, openScans, pushReaches, runScan, scanViews, type ScanRow } from "@/lib/scans";
import { createAdminClient } from "@/lib/supabase/server";
import { isoDateStr, mealType } from "@/lib/validation";

export const maxDuration = 60;

/** Vercel refuses bodies over 4.5 MB; the app compresses well below this. */
const MAX_TOTAL = 4_300_000;

const meta = z.object({
  id: z.uuid(),
  kind: z.enum(["photo", "label", "text"]),
  method: z.enum(["photo", "label", "text", "voice"]).optional(),
  local_date: isoDateStr,
  captured_at: z.iso.datetime({ offset: true }),
  timezone: z.string().max(64).refine(isValidTimeZone),
  backdated: z.boolean().default(false),
  meal_type: mealType.optional(),
  description: z.string().trim().max(1500).optional(),
  source: z.enum(["ios", "web"]).default("ios"),
});

const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * Hand over a scan. Answers as soon as it is stored safely; the analysis runs
 * after the response, so nothing depends on the phone staying connected.
 * Sending the same scan again just returns where it is.
 */
export const POST = handler(async (req: Request) => {
  const { profile } = await requireUserOrDevice();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_TOTAL) throw new HttpError(413, "too_large", "Those photos are too large.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "bad_form", "The upload was incomplete.");
  }
  let json: unknown;
  try {
    json = JSON.parse(String(form.get("meta") ?? ""));
  } catch {
    throw new HttpError(400, "bad_json", "The upload was incomplete.");
  }
  const parsed = meta.safeParse(json);
  if (!parsed.success) throw new HttpError(400, "invalid", parsed.error.issues[0]?.message ?? "Invalid scan.");
  const m = parsed.data;

  const answer = async (row: ScanRow, status: number) => ok({ scan: (await scanViews([row]))[0], push: await pushReaches(profile.id) }, { status });
  const admin = createAdminClient();
  const { data: known } = await admin.from("scans").select("user_id").eq("id", m.id).maybeSingle();
  if (known && known.user_id !== profile.id) throw new HttpError(409, "conflict", "This scan belongs to another account.");
  if (known) {
    after(async () => {
      for (const id of await dueScans({ userId: profile.id })) await runScan(id);
    });
    return answer((await getScan(profile.id, m.id))!, 200);
  }

  const files = form.getAll("photo").filter((f): f is File => f instanceof File);
  const maxPhotos = m.kind === "label" ? 1 : (await loadSettings()).limits.maxPhotos;
  if (m.kind === "text" ? !m.description || m.description.length < 2 : !files.length) throw new HttpError(400, "empty", m.kind === "text" ? "Describe what you ate." : "There's no photo to analyze.");
  if (files.length > maxPhotos) throw new HttpError(400, "too_many", `Up to ${maxPhotos} photos per meal.`);
  if ((await openScans(profile.id)).length >= 50) throw new HttpError(429, "too_many_open", "You have a lot of unfinished scans. Finish or remove some first.");

  const paths: string[] = [];
  for (const [i, f] of files.entries()) {
    const buf = Buffer.from(await f.arrayBuffer());
    if (!isJpeg(buf)) throw new HttpError(400, "bad_photo", "We couldn't read that photo. Please retake it.");
    // Same name every time, so a repeated upload replaces the file instead of adding one.
    const path = `${profile.id}/scan-${m.id}-${i}.jpg`;
    const { error } = await admin.storage.from("meal-photos").upload(path, buf, { contentType: "image/jpeg", upsert: true });
    if (error) throw new HttpError(503, "storage", "Couldn't store the photo. Please try again.");
    paths.push(path);
  }
  const { error } = await admin.from("scans").insert({
    id: m.id,
    user_id: profile.id,
    kind: m.kind,
    method: m.method ?? m.kind,
    source: m.source,
    local_date: m.local_date,
    captured_at: m.captured_at,
    timezone: m.timezone,
    backdated: m.backdated,
    meal_type: m.meal_type ?? null,
    description: m.description || null,
    photo_paths: paths,
  });
  // 23505: the same scan arrived twice at once, or was canceled a moment ago. The first one stands.
  if (error && error.code !== "23505") throw error;
  const row = await getScan(profile.id, m.id);
  if (!row) throw new HttpError(409, "conflict", "This scan belongs to another account.");
  if (row.status === "canceled" && paths.length) await admin.storage.from("meal-photos").remove(paths);
  else after(() => runScan(m.id));
  return answer(row, 202);
});

/** Everything unfinished, plus any scans asked for by id. Also nudges scans that were left waiting. */
export const GET = handler(async (req: Request) => {
  const { profile } = await requireUserOrDevice();
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter((x) => z.uuid().safeParse(x).success).slice(0, 50);
  const open = await openScans(profile.id);
  const extra = ids.filter((id) => !open.some((s) => s.id === id));
  const more = extra.length ? ((await createAdminClient().from("scans").select("*").eq("user_id", profile.id).in("id", extra)).data as ScanRow[] | null) ?? [] : [];
  const due = await dueScans({ userId: profile.id });
  if (due.length) {
    after(async () => {
      await Promise.all(due.map((id) => runScan(id)));
    });
  }
  return ok({ scans: await scanViews([...open, ...more]) });
});
