"use client";
import { useState } from "react";
import { cn } from "@/components/ui/primitives";

/**
 * Strava brand elements (developers.strava.com/guidelines). Strava requires its
 * own unmodified artwork: download the official "Connect with Strava" button
 * and "Powered by Strava" logos from that page and save them as
 *   public/brand/strava/btn_strava_connect_with_orange.svg
 *   public/brand/strava/api_logo_pwrdBy_strava_horiz_orange.svg
 *   public/brand/strava/api_logo_pwrdBy_strava_horiz_white.svg
 * Until those files exist, a text equivalent in Strava orange (#FC5200) is shown.
 */
export const STRAVA_ORANGE = "#FC5200";

function BrandImage({ src, alt, className, fallback }: { src: string; alt: string; className?: string; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element -- official artwork must be shown unmodified
  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
}

export function StravaConnectButton({ onClick, loading, disabled }: { onClick: () => void; loading?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      aria-label="Connect with Strava"
      className={cn("mx-auto flex h-12 items-center justify-center rounded-md transition active:scale-[0.98] disabled:opacity-60", loading && "animate-pulse")}
    >
      <BrandImage
        src="/brand/strava/btn_strava_connect_with_orange.svg"
        alt="Connect with Strava"
        className="h-12 w-auto"
        fallback={
          <span className="flex h-12 items-center rounded-md px-6 text-[15px] font-bold tracking-wide text-white" style={{ background: STRAVA_ORANGE }}>
            Connect with Strava
          </span>
        }
      />
    </button>
  );
}

export function PoweredByStrava({ className }: { className?: string }) {
  const text = (
    <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: STRAVA_ORANGE }}>
      Powered by Strava
    </span>
  );
  return (
    <span className={cn("inline-flex items-center", className)}>
      <span className="dark:hidden">
        <BrandImage src="/brand/strava/api_logo_pwrdBy_strava_horiz_orange.svg" alt="Powered by Strava" className="h-4 w-auto" fallback={text} />
      </span>
      <span className="hidden dark:inline">
        <BrandImage src="/brand/strava/api_logo_pwrdBy_strava_horiz_white.svg" alt="Powered by Strava" className="h-4 w-auto" fallback={text} />
      </span>
    </span>
  );
}

/** Required link back to the activity on Strava (bold, underlined, Strava orange). */
export function ViewOnStrava({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-sm font-bold underline" style={{ color: STRAVA_ORANGE }}>
      View on Strava
    </a>
  );
}
