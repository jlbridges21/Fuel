"use client";
import { useState } from "react";
import { BrandMark } from "@/components/home/brand-header";
import { cn } from "@/components/ui/primitives";

/** Meal photo thumbnail with a tasteful placeholder (missing, expired or failed URLs). */
export function MealThumb({ url, size = 56, className }: { url?: string | null; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div
        className={cn("flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-soft to-muted text-primary/70 dark:text-primary-bright/70", className)}
        style={{ width: size, height: size }}
        aria-hidden
      >
        <BrandMark className="opacity-80" style={{ width: size * 0.62, height: size * 0.62 }} />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs from private storage
    <img src={url} alt="" width={size} height={size} onError={() => setFailed(true)} className={cn("shrink-0 rounded-2xl object-cover", className)} style={{ width: size, height: size }} loading="lazy" />
  );
}
