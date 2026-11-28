import { z } from "zod";
import { handler, ok, parseJson } from "@/lib/api";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Sign-up pre-check: friendly message for emails that aren't on the
 * allowlist. (The database trigger enforces the allowlist regardless.)
 * The configured SUPER_ADMIN_EMAIL is approved automatically on first use.
 */
const attempts = new Map<string, { n: number; at: number }>();

export const POST = handler(async (req: Request) => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const a = attempts.get(ip);
  const now = Date.now();
  if (a && now - a.at < 60_000 && a.n >= 10) return Response.json({ error: "Too many attempts. Wait a minute." }, { status: 429 });
  attempts.set(ip, a && now - a.at < 60_000 ? { n: a.n + 1, at: a.at } : { n: 1, at: now });

  const { email } = await parseJson(req, z.object({ email: z.string().trim().toLowerCase().email().max(200) }));
  const admin = createAdminClient();
  if (serverEnv.superAdminEmail && email === serverEnv.superAdminEmail) {
    await admin.from("approved_emails").upsert({ email, grant_role: "super_admin", status: "approved", note: "Bootstrap super-admin" }, { onConflict: "email" });
    return ok({ approved: true });
  }
  const { data } = await admin.from("approved_emails").select("status").eq("email", email).maybeSingle();
  return ok({ approved: data?.status === "approved" });
});
