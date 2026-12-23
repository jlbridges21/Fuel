"use client";
/**
 * Subscriptions in the iPhone app, bought through Apple (Swift side:
 * ios/App/Native/Purchases). The phone only says that something may have
 * changed; our server asks RevenueCat and decides what the account can do.
 */
import type { QueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../client/api";
import type { MeResponse } from "../client/hooks";
import { NATIVE } from "./flag";
import { native } from "./native";

export interface PlanOffer {
  id: string;
  product: string;
  plan: "monthly" | "annual";
  /** As written by the App Store, in the person's own currency: "$39.99". */
  price: string;
  /** The yearly price divided by twelve, as text. */
  perMonth: string | null;
}

export interface PurchasesPlugin {
  /** Without a user id: nobody is signed in. */
  setUser(o: { userId?: string }): Promise<{ ready: boolean }>;
  plans(o: { userId: string }): Promise<{ plans: PlanOffer[]; next: string | null }>;
  purchase(o: { userId: string; id: string }): Promise<void>;
  /** Quietly sends RevenueCat anything bought on this phone that it may have missed. */
  resend(o: { userId: string }): Promise<void>;
  restore(o: { userId: string }): Promise<{ found: boolean }>;
  /** Apple's own sheet for changing or canceling. Resolves when it closes. */
  manage(): Promise<void>;
  addListener(event: "changed", fn: (e: { active: boolean }) => void): Promise<{ remove: () => Promise<void> }>;
}

export type PurchaseCode = "canceled" | "pending" | "offline" | "other_account" | "not_allowed" | "already" | "busy" | "unavailable" | "not_configured" | "failed";
export const purchaseCode = (e: unknown): PurchaseCode => ((e as { code?: PurchaseCode } | null)?.code ?? "failed");

/** What to tell someone when Apple or RevenueCat says no. Nothing for "canceled": they know. */
export const PURCHASE_MESSAGES: Record<Exclude<PurchaseCode, "canceled">, string> = {
  pending: "Waiting for approval. Your plan starts by itself as soon as the purchase is approved.",
  offline: "Couldn't reach the App Store. Check your connection and try again.",
  other_account: "The subscription on this Apple Account belongs to a different Point & Eat account. Sign in to that account to use it.",
  not_allowed: "Purchases are turned off on this iPhone. You can allow them in Settings → Screen Time.",
  already: "You already have this plan. Tap Restore Purchases to use it here.",
  busy: "A purchase is already in progress. Give it a moment.",
  unavailable: "Plans aren't available right now. Please try again in a little while.",
  not_configured: "Plans aren't available right now. Please try again in a little while.",
  failed: "The purchase didn't go through, and you haven't been subscribed. Please try again.",
};

type PlanInfo = NonNullable<MeResponse["plan"]>;
export const isPaid = (p: { plan: string } | null | undefined) => p?.plan === "monthly" || p?.plan === "annual";

/** Set from the moment Apple takes a payment until our server confirms it, across restarts. */
const UNCONFIRMED = "pe-plan-unconfirmed";
const unconfirmed = {
  is: (userId: string) => {
    try {
      return localStorage.getItem(UNCONFIRMED) === userId;
    } catch {
      return false;
    }
  },
  set: (userId: string | null) => {
    try {
      if (userId) localStorage.setItem(UNCONFIRMED, userId);
      else localStorage.removeItem(UNCONFIRMED);
    } catch {
      /* storage blocked: the app still checks while it's open */
    }
  },
};

/** Has our server check this person's subscription now, and puts the answer on screen. */
export async function confirmPlan(qc: QueryClient, userId: string): Promise<PlanInfo> {
  const { plan } = await api<{ plan: PlanInfo }>("/api/billing/sync", { method: "POST", json: {} });
  if (qc.getQueryData<MeResponse>(["me"])?.profile.id === userId) {
    qc.setQueryData<MeResponse>(["me"], (d) => (d ? { ...d, plan } : d));
    void qc.invalidateQueries({ queryKey: ["me"] });
  }
  if (isPaid(plan) && unconfirmed.is(userId)) unconfirmed.set(null);
  return plan;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** After a purchase or restore. True once the server agrees; false if it's still checking (it keeps trying later). */
export async function unlock(qc: QueryClient, userId: string): Promise<boolean> {
  unconfirmed.set(userId);
  for (const pause of [0, 1000, 2000, 4000, 8000]) {
    await wait(pause);
    try {
      if (isPaid(await confirmPlan(qc, userId))) return true;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.code === "not_configured")) break;
    }
  }
  return false;
}

/** One at a time and in order, so signing out and in quickly can't leave the wrong person set. */
let last: Promise<unknown> = Promise.resolve();
export function setPurchaser(userId: string | null): Promise<unknown> {
  if (!NATIVE) return last;
  last = last.then(async () => (await native()).Purchases.setUser(userId ? { userId } : {})).catch(() => undefined);
  return last;
}

/** Runs while someone is signed in: renewals, refunds, a parent's approval, and purchases not confirmed yet. */
export function watchPurchases(qc: QueryClient, userId: string): () => void {
  let stopped = false;
  let handle: { remove: () => Promise<void> } | null = null;
  const check = async () => {
    if (stopped || !unconfirmed.is(userId)) return;
    try {
      if (isPaid(await confirmPlan(qc, userId)) || stopped) return;
      await (await native()).Purchases.resend({ userId });
      await confirmPlan(qc, userId);
    } catch {
      /* tried again next time the app opens or the connection returns */
    }
  };
  const onOnline = () => void check();
  const onVisible = () => document.visibilityState === "visible" && void check();
  void (async () => {
    const { Purchases } = await native();
    const h = await Purchases.addListener("changed", ({ active }) => {
      const plan = qc.getQueryData<MeResponse>(["me"])?.plan;
      // Ask our server only when Apple and our records disagree.
      if (!stopped && plan?.plan !== "comp" && (active !== isPaid(plan) || unconfirmed.is(userId))) void confirmPlan(qc, userId).catch(() => undefined);
    });
    if (stopped) return void h.remove();
    handle = h;
    await setPurchaser(userId);
    void check();
  })().catch(() => undefined);
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stopped = true;
    void handle?.remove();
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
