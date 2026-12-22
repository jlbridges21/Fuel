"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { supabaseBrowser } from "../supabase/client";
import { NATIVE } from "../native/flag";
import { eraseSavedData } from "../native/cache";
import { forgetThisIphone } from "../native/push";
import { endNativeSession, nativeSession } from "../native/session";
import { clearOutbox, flushOutbox, outboxItems, setOutboxOwner } from "./outbox";

/** Preferences of this browser or phone, not of a person. Everything else we saved is removed on sign-out. */
const KEEP_KEYS = ["fuel-theme", "fuel-install-hidden-until", "fuel-outbox-v1"];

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
      if (userId) await eraseSavedData(userId).catch(() => undefined);
      await endNativeSession();
    }
    await clearOutbox();
    await setOutboxOwner(null).catch(() => undefined);
    clearPersonalStorage();
    qc.clear();
  }, [qc]);
}

/** Sign out. Sends anything logged offline first; asks before leaving unsent items behind. */
export function useSignOut() {
  const router = useRouter();
  const erase = useEraseDevice();
  return useCallback(async () => {
    if (outboxItems().length) await flushOutbox();
    const left = outboxItems().length;
    if (left && !window.confirm(`${left} ${left === 1 ? "item you logged offline hasn't" : "items you logged offline haven't"} been sent yet and will be lost. Sign out anyway?`)) return;
    if (NATIVE) await forgetThisIphone();
    else await supabaseBrowser().auth.signOut();
    await erase();
    router.replace("/login");
    if (!NATIVE) router.refresh();
  }, [erase, router]);
}
