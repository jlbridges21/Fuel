/* Server-safe: no client-only helpers, so these render in server layouts too. */
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

/**
 * Concentric "plate" rings from the Point & Eat mark, used as a quiet
 * decoration on brand-gradient surfaces.
 */
export function PlateRings({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" className={`pointer-events-none ${className ?? ""}`} fill="none" stroke="currentColor" aria-hidden>
      <circle cx="100" cy="100" r="96" strokeWidth="2" />
      <circle cx="100" cy="100" r="70" strokeWidth="9" />
      <circle cx="100" cy="100" r="44" strokeWidth="2" />
      {/* scan-frame corners */}
      <path d="M8 46V20a12 12 0 0 1 12-12h26M154 8h26a12 12 0 0 1 12 12v26M192 154v26a12 12 0 0 1-12 12h-26M46 192H20a12 12 0 0 1-12-12v-26" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

/** Solid hero-blue strip under the iOS status bar (see .status-bar-band). */
export function StatusBarBand() {
  return <div className="status-bar-band" aria-hidden />;
}

/**
 * Home's brand hero: the white Point & Eat lockup on the brand gradient, a
 * large greeting and the week strip. Content below overlaps its rounded base.
 */
export function HomeHero({ title, eyebrow, right, children }: { title: ReactNode; eyebrow?: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <header className="hero-surface pt-safe relative overflow-hidden rounded-b-[32px] text-white">
      <StatusBarBand />
      <PlateRings className="absolute -right-20 top-[calc(env(safe-area-inset-top)+20px)] h-72 w-72 text-white/[0.09]" />
      <div className="relative mx-auto max-w-xl px-4 pb-20">
        <div className="flex h-14 items-center">
          <Image src="/icons/logo-horizontal-white.svg" alt="Point & Eat" width={118} height={28} priority className="h-7 w-auto" />
          <div className="flex-1" />
          {right}
        </div>
        <div className="mt-1 mb-3">
          {eyebrow && <p className="text-[13px] font-medium text-white/75">{eyebrow}</p>}
          <h1 className="font-display text-[28px] font-bold leading-tight">{title}</h1>
        </div>
        {children}
      </div>
    </header>
  );
}

/** The Point & Eat symbol (scan frame, plate, fork and knife) in `currentColor`. */
export function BrandMark({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 1024 1024" className={className} style={style} aria-hidden>
      <path d="M178 398V274a96 96 0 0 1 96-96h124M846 398V274a96 96 0 0 0-96-96H626M178 626v124a96 96 0 0 0 96 96h124M846 626v124a96 96 0 0 1-96 96H626" fill="none" stroke="currentColor" strokeWidth="52" strokeLinecap="round" />
      <circle cx="512" cy="512" r="151" fill="none" stroke="currentColor" strokeWidth="34" />
      <circle cx="512" cy="512" r="104" fill="none" stroke="currentColor" strokeWidth="14" />
      <g fill="currentColor">
        <rect x="252" y="342" width="17" height="104" rx="8.5" />
        <rect x="279" y="342" width="17" height="104" rx="8.5" />
        <rect x="306" y="342" width="17" height="104" rx="8.5" />
        <path d="M252 430h71v18c0 34-17 56-35.5 60-18.5-4-35.5-26-35.5-60z" />
        <rect x="274" y="492" width="28" height="190" rx="14" />
        <path d="M766 346c0-16-10-22-20-15-28 20-40 84-40 150v44c0 22 10 34 20 40v114a14 14 0 0 0 28 0V560c8-4 12-12 12-24z" />
      </g>
    </svg>
  );
}
