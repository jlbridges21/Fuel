"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore } from "react";
import { AI_CONSENT_NEEDED_EVENT, AI_CONSENT_VERSION } from "../consent-info";
import { NATIVE } from "../native/flag";
import { api } from "./api";
import { useMe, type MeResponse } from "./hooks";

/** The one consent sheet in the app shell: open while someone is waiting for an answer. */
type Ask = { resolve: (granted: boolean) => void };
let pending: Ask | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  // Safety net: the server refused an AI request because permission is missing or out of date.
  window.addEventListener(AI_CONSENT_NEEDED_EVENT, () => {
    if (pending) return;
    pending = { resolve: () => undefined };
    emit();
  });
}

export function useConsentSheet() {
  const open = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => pending !== null,
    () => false,
  );
  const answer = useCallback((granted: boolean) => {
    const p = pending;
    pending = null;
    emit();
    p?.resolve(granted);
  }, []);
  return { open, answer };
}

export function useAiConsent() {
  const me = useMe();
  const qc = useQueryClient();
  const state = me.data?.ai.consent;

  const save = useCallback(
    async (granted: boolean) => {
      await api("/api/consent", { method: "POST", json: { kind: "ai_processing", granted, version: AI_CONSENT_VERSION, source: NATIVE ? "ios" : "web" } });
      qc.setQueryData<MeResponse>(["me"], (d) => (d ? { ...d, ai: { ...d.ai, consent: granted ? "granted" : "declined" } } : d));
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
    [qc],
  );

  /** Run before any AI action that isn't on its own gated page. Resolves true once allowed. */
  const ensure = useCallback((): Promise<boolean> => {
    if (state === "granted") return Promise.resolve(true);
    pending?.resolve(false);
    return new Promise((resolve) => {
      pending = { resolve };
      emit();
    });
  }, [state]);

  return { state, save, ensure };
}
