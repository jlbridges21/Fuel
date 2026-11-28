"use client";
import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/primitives";

const DEFAULT_MESSAGES = ["Analyzing your meal…", "Identifying ingredients…", "Estimating portions…", "Calculating nutrition…"];

/** Analysis screen. Messages rotate for context only; no fake progress percentage. */
export function Analyzing({ imageUrl, onCancel, messages = DEFAULT_MESSAGES }: { imageUrl?: string | null; onCancel?: () => void; messages?: string[] }) {
  const [i, setI] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % messages.length), 2600);
    const s = setTimeout(() => setSlow(true), 20_000);
    return () => {
      clearInterval(t);
      clearTimeout(s);
    };
  }, [messages.length]);

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-40 flex flex-col items-center justify-center bg-bg px-6">
      <div className="relative aspect-square w-full max-w-[320px] overflow-hidden rounded-[32px] bg-muted shadow-xl">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
          <img src={imageUrl} alt="Your meal" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Sparkles className="h-16 w-16 text-primary" />
          </div>
        )}
        <div className="scan-line absolute inset-x-0 top-0 h-1/3 bg-gradient-to-b from-transparent via-primary/35 to-transparent" />
        <div className="absolute inset-0 rounded-[32px] ring-1 ring-inset ring-white/20" />
      </div>
      <p className="mt-8 text-lg font-semibold" aria-live="polite">
        {messages[i]}
      </p>
      <p className="mt-1 h-5 text-sm text-fg-muted">{slow ? "This is taking a little longer than usual…" : ""}</p>
      {onCancel && (
        <Button variant="ghost" className="mt-6" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </div>
  );
}
