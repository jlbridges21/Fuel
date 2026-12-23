"use client";
import { useId, type ReactNode } from "react";
import { cn } from "./primitives";

/** Animated circular progress. `value` 0..1 (values >1 show a full ring). */
export function ProgressRing({
  value,
  size = 120,
  stroke = 10,
  color = "var(--cal)",
  track = "var(--ring-track)",
  children,
  className,
  label,
  gradient,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
  className?: string;
  label?: string;
  /** Brand gradient stops (start → end) painted along the ring instead of `color`. */
  gradient?: string[];
}) {
  const gid = `ring${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className={cn("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90">
        {gradient && (
          <defs>
            <linearGradient id={gid} x1="0" y1="1" x2="1" y2="0">
              {gradient.map((c, i) => (
                <stop key={i} offset={i / Math.max(1, gradient.length - 1)} stopColor={c} />
              ))}
            </linearGradient>
          </defs>
        )}
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={gradient ? `url(#${gid})` : color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(.2,.8,.2,1)" }}
        />
      </svg>
      {children && <div className="fixed-text absolute inset-0 flex flex-col items-center justify-center">{children}</div>}
    </div>
  );
}

export function ProgressBar({ value, color = "var(--primary)", className, height = 8 }: { value: number; color?: string; className?: string; height?: number }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-[var(--ring-track)]", className)} style={{ height }}>
      <div className="h-full rounded-full" style={{ width: `${v * 100}%`, background: color, transition: "width 600ms cubic-bezier(.2,.8,.2,1)" }} />
    </div>
  );
}
