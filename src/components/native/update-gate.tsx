"use client";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/client/http";
import { nativeConfig } from "@/lib/native/flag";
import { native } from "@/lib/native/native";
import { updateState, type UpdateState } from "@/lib/version";

/** Opens this app's App Store page. Works before we know the store address: it searches by name. */
const STORE_FALLBACK = "https://apps.apple.com/us/search?term=Point%20%26%20Eat";
const CHECK_EVERY_MS = 60 * 60_000;

/**
 * "Please update" when the server says this version is too old, or a small
 * reminder when a newer one is recommended. If the check fails for any reason,
 * the app opens normally.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UpdateState>("ok");
  const [later, setLater] = useState(false);
  const [store, setStore] = useState(STORE_FALLBACK);

  useEffect(() => {
    let last = 0;
    const check = async () => {
      if (Date.now() - last < CHECK_EVERY_MS) return;
      last = Date.now();
      try {
        const res = await apiFetch("/api/app/version", { cache: "no-store" });
        if (!res.ok) return;
        const rules = (await res.json()) as { minVersion?: unknown; recommendedVersion?: unknown; storeUrl?: unknown };
        setState(updateState(nativeConfig().version, rules));
        if (typeof rules.storeUrl === "string" && rules.storeUrl.startsWith("https://apps.apple.com/")) setStore(rules.storeUrl);
      } catch {
        last = 0; // offline: try again next time, and never lock anyone out
      }
    };
    void check();
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const update = () => void native().then(({ Browser }) => Browser.open({ url: store }));

  if (state === "required")
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center" data-testid="update-required">
        <Image src="/icons/mark.svg" alt="" width={64} height={64} />
        <h1 className="font-display text-2xl font-bold">Please update Point &amp; Eat</h1>
        <p className="max-w-xs text-fg-muted">This version no longer works with our service. Your meals and progress are safe in your account.</p>
        <Button size="lg" onClick={update}>
          Open the App Store
        </Button>
      </div>
    );
  return (
    <>
      {children}
      {state === "recommended" && !later && (
        <div className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-40 mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-line bg-elevated p-3 shadow-lg" role="status" data-testid="update-recommended">
          <p className="min-w-0 flex-1 text-sm font-medium">A new version is available.</p>
          <Button size="sm" variant="secondary" onClick={() => setLater(true)}>
            Later
          </Button>
          <Button size="sm" onClick={update}>
            Update
          </Button>
        </div>
      )}
    </>
  );
}
