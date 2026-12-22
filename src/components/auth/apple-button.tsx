"use client";
import { useState } from "react";
import { AppleCanceled, signInWithApple } from "@/lib/native/apple";
import { NATIVE } from "@/lib/native/flag";

/** Apple's own logo artwork and button rules: black on light, white on dark, at least as prominent as other options. */
export function AppleButton({ label, onError }: { label: "Sign in with Apple" | "Sign up with Apple" | "Continue with Apple"; onError: (message: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  if (!NATIVE) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        onError(null);
        try {
          await signInWithApple(); // the app moves to Home as soon as the session exists
        } catch (e) {
          if (!(e instanceof AppleCanceled)) onError((e as Error).message);
          setBusy(false);
        }
      }}
      className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-black text-[17px] font-semibold text-white transition active:scale-[0.98] disabled:opacity-60 dark:bg-white dark:text-black"
    >
      <svg viewBox="0 0 384 512" className="h-[19px] w-auto" fill="currentColor" aria-hidden>
        <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
      </svg>
      {busy ? "One moment…" : label}
    </button>
  );
}

export function OrDivider() {
  if (!NATIVE) return null;
  return (
    <div className="flex items-center gap-3 text-xs text-fg-subtle" aria-hidden>
      <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
    </div>
  );
}
