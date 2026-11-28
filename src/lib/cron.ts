import "server-only";
import { timingSafeEqual } from "crypto";
import { serverEnv } from "./env";

/** Accepts `Authorization: Bearer <CRON_SECRET>` (Vercel Cron and Supabase pg_cron both send this). */
export function isAuthorizedCron(req: Request): boolean {
  const secret = serverEnv.cronSecret;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
