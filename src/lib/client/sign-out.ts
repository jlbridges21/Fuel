"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { supabaseBrowser } from "../supabase/client";
import { NATIVE } from "../native/flag";
import { eraseSavedData } from "../native/cache";
import { forgetThisIphone } from "../native/push";
import { native } from "../native/native";
import { closePaywall } from "./paywall";
import { setPurchaser } from "../native/purchases";
import { resetScans } from "../native/scans";
import { api } from "./api";
import { resetSelectedDate } from "./hooks";
import { endNativeSession, nativeSession } from "../native/session";
import { clearOutbox, flushOutbox, outboxItems, setOutboxOwner } from "./outbox";

/** Preferences of this browser or phone, not of a person. Everything else we saved is removed on sign-out. */
const KEEP_KEYS = ["fuel-theme", "fuel-install-hidden-until", "fuel-outbox-v1"];

/** What would be lost by signing out now, or null if nothing. */
export function signOutWarning(items: number, scans: number): string | null {
  if (!items && !scans) return null;
  const parts = [scans && `${scans} ${scans === 1 ? "photo or scan" : "photos or scans"}`, items && `${items} ${items === 1 ? "item" : "items"} you logged offline`].filter(Boolean);
  const one = items + scans === 1;
  return `${parts.join(" and ")} ${one ? "hasn't" : "haven't"} been sent yet and will be lost. Sign out anyway?`;
}

const unsentScans = async (userId: string) => (await native().then((p) => p.Scans.unsent({ userId })).catch(() => ({ count: 0 }))).count;
/** Nothing of this person's stays behind to be sent later, and their background key stops working. */
async function eraseScans(userId: string) {
  const { key } = await native().then((p) => p.Scans.erase({ userId })).catch(() => ({ key: null }));
  resetScans();
  if (key) await Promise.race([api("/api/device", { method: "DELETE", json: { key } }).catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
}

export function clearPersonalStorage() {
  try {
    for (const k of Object.keys(localStorage)) if (/^(fuel-|pe-)/.test(k) && !KEEP_KEYS.includes(k)) localStorage.removeItem(k);
    sessionStorage.clear();
  } catch {
    /* storage blocked */
  }
}

/** Removes everything about the signed-in person from this device. */
export function useEraseDevice() {
  const qc = useQueryClient();
  return useCallback(async () => {
    const session = nativeSession();
    const userId = NATIVE && session.state === "in" ? session.userId : null;
    if (NATIVE) {
      if (userId) await eraseScans(userId);
      if (userId) await eraseSavedData(userId).catch(() => undefined);
      closePaywall();
      await setPurchaser(null);
      await endNativeSession();
    }
    await clearOutbox();
    await setOutboxOwner(null).catch(() => undefined);
    clearPersonalStorage();
    resetSelectedDate();
    qc.clear();
  }, [qc]);
}

/** Sign out. Sends anything logged offline first; asks before leaving unsent items behind. */
export function useSignOut() {
  const router = useRouter();
  const erase = useEraseDevice();
  return useCallback(async () => {
    if (outboxItems().length) await flushOutbox();
    const session = nativeSession();
    const scans = NATIVE && session.state === "in" ? await unsentScans(session.userId) : 0;
    const warning = signOutWarning(outboxItems().length, scans);
    if (warning && !window.confirm(warning)) return;
    if (NATIVE) await forgetThisIphone();
    else await supabaseBrowser().auth.signOut();
    await erase();
    router.replace("/login");
    if (!NATIVE) router.refresh();
  }, [erase, router]);
}
