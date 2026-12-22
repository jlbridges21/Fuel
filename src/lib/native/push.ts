"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { api } from "../client/api";
import { nativeConfig } from "./flag";
import { native } from "./native";
import { nativeSession } from "./session";

/**
 * Apple push for the iPhone app. iOS permission is requested only when someone
 * turns reminders on. While they stay on, the token is re-registered at every
 * launch, because Apple can replace it at any time.
 */
interface SavedPush {
  token: string;
}

const user = () => {
  const s = nativeSession();
  return s.state === "in" ? s.userId : null;
};

async function saved(): Promise<SavedPush | null> {
  const id = user();
  if (!id) return null;
  try {
    const { value } = await (await native()).Store.read({ user: id, name: "push" });
    return value ? (JSON.parse(value) as SavedPush) : null;
  } catch {
    return null;
  }
}

/** Asks iOS for the current device token. */
async function currentToken(): Promise<string> {
  const { PushNotifications } = await native();
  return new Promise<string>((resolve, reject) => {
    const handles: Array<{ remove: () => Promise<void> }> = [];
    const done = (fn: () => void) => {
      clearTimeout(timer);
      handles.forEach((h) => void h.remove());
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error("Apple didn't answer. Check your connection and try again."))), 15_000);
    void (async () => {
      handles.push(await PushNotifications.addListener("registration", (t) => done(() => resolve(t.value.toLowerCase()))));
      handles.push(await PushNotifications.addListener("registrationError", () => done(() => reject(new Error("This iPhone couldn't register for notifications. Please try again.")))));
      await PushNotifications.register();
    })().catch((e) => done(() => reject(e)));
  });
}

async function registerWithServer(): Promise<string> {
  const id = user();
  const before = await saved();
  const token = await currentToken();
  await api("/api/push", { method: "POST", json: { platform: "ios", token, environment: nativeConfig().pushEnvironment, previous: before?.token } });
  if (id) await (await native()).Store.write({ user: id, name: "push", value: JSON.stringify({ token } satisfies SavedPush) });
  return token;
}

/** At launch: keep the token current if this person turned reminders on here. Never prompts. */
export async function refreshPushRegistration(): Promise<void> {
  try {
    if (!(await saved())) return;
    const { PushNotifications } = await native();
    if ((await PushNotifications.checkPermissions()).receive !== "granted") return;
    await registerWithServer();
  } catch {
    /* tried again at the next launch */
  }
}

/** Before signing out: this iPhone must stop getting this person's reminders. */
export async function forgetThisIphone(): Promise<void> {
  const s = await saved();
  if (!s) return;
  await Promise.race([api("/api/push", { method: "DELETE", json: { endpoint: `apns:${s.token}` } }).catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
  // Even if the server couldn't be told, this app stops accepting the token's notifications.
  await (await native()).PushNotifications.unregister().catch(() => undefined);
}

export type NativePushState = "loading" | "off" | "on" | "denied";

export function useNativePush() {
  const qc = useQueryClient();
  const [state, setState] = useState<NativePushState>("loading");
  const [endpoint, setEndpoint] = useState<string | null>(null);

  const check = useCallback(async () => {
    const { PushNotifications } = await native();
    const { receive } = await PushNotifications.checkPermissions();
    const s = await saved();
    setEndpoint(s ? `apns:${s.token}` : null);
    setState(receive === "denied" ? "denied" : receive === "granted" && s ? "on" : "off");
  }, []);

  useEffect(() => {
    const run = () => void check().catch(() => setState("off"));
    run();
    // Coming back from the Settings app.
    const onVisible = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [check]);

  const enable = useCallback(async () => {
    const { PushNotifications } = await native();
    const { receive } = await PushNotifications.requestPermissions();
    if (receive !== "granted") {
      setState("denied");
      throw new Error("Notifications weren't allowed.");
    }
    const token = await registerWithServer();
    setEndpoint(`apns:${token}`);
    setState("on");
    void qc.invalidateQueries({ queryKey: ["notif"] });
  }, [qc]);

  const disable = useCallback(async () => {
    const s = await saved();
    const id = user();
    if (s) await api("/api/push", { method: "DELETE", json: { endpoint: `apns:${s.token}` } });
    const { PushNotifications, Store } = await native();
    if (id) await Store.remove({ user: id, name: "push" });
    await PushNotifications.unregister().catch(() => undefined);
    setEndpoint(null);
    setState("off");
    void qc.invalidateQueries({ queryKey: ["notif"] });
  }, [qc]);

  return { state, endpoint, enable, disable };
}
