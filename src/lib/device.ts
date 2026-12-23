import "server-only";
import { randomBytes } from "crypto";
import { headers } from "next/headers";
import { HttpError, requireUser, type Profile } from "./api";
import { sha256 } from "./health/crypto";
import { clientFor } from "./supabase/as-user";
import { createAdminClient } from "./supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Device keys: how the iPhone app's background uploads, widgets, Siri and Health
 * sync identify themselves. They can run long after the sign-in token went stale
 * and must never refresh it (that would sign the app out). A key opens only the
 * routes that call requireUserOrDevice(), and dies at sign-out.
 */
const PATTERN = /^Bearer\s+(pek_[A-Za-z0-9_-]{40,})$/i;
const MAX_KEYS = 10;

export const newDeviceKey = () => `pek_${randomBytes(32).toString("base64url")}`;

export interface Caller {
  profile: Profile;
  supabase: SupabaseClient;
  device: boolean;
}

export async function issueDeviceKey(userId: string, label: string | null): Promise<string> {
  const admin = createAdminClient();
  const key = newDeviceKey();
  const { error } = await admin.from("device_keys").insert({ user_id: userId, key_hash: sha256(key), label });
  if (error) throw new Error(`device_keys: ${error.message}`);
  // Reinstalling the app leaves its old key behind; only the newest few keep working.
  const { data } = await admin.from("device_keys").select("id").eq("user_id", userId).is("revoked_at", null).order("created_at", { ascending: false }).range(MAX_KEYS, MAX_KEYS + 50);
  if (data?.length) await admin.from("device_keys").update({ revoked_at: new Date().toISOString() }).in("id", data.map((k) => k.id));
  return key;
}

export async function revokeDeviceKey(key: string): Promise<void> {
  await createAdminClient().from("device_keys").update({ revoked_at: new Date().toISOString() }).eq("key_hash", sha256(key)).is("revoked_at", null);
}

/** The signed-in person, or the person a device key belongs to. */
export async function requireUserOrDevice(): Promise<Caller> {
  const m = PATTERN.exec((await headers()).get("authorization")?.trim() ?? "");
  if (!m) {
    const { profile, supabase } = await requireUser();
    return { profile, supabase, device: false };
  }
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("device_keys").select("id, user_id, last_used_at, revoked_at").eq("key_hash", sha256(m[1])).maybeSingle();
  if (error) throw new HttpError(503, "auth_unavailable", "Couldn't check your sign-in. Please try again.");
  if (!row || row.revoked_at) throw new HttpError(401, "device_revoked", "Open Point & Eat and sign in again.");
  const { data: profile } = await admin.from("profiles").select("*").eq("id", row.user_id).maybeSingle<Profile>();
  if (!profile) throw new HttpError(401, "device_revoked", "Open Point & Eat and sign in again.");
  if (profile.status === "disabled") throw new HttpError(403, "disabled", "This account has been disabled.");
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at).getTime() > 3_600_000) await admin.from("device_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  return { profile, supabase: clientFor(profile.id), device: true };
}
