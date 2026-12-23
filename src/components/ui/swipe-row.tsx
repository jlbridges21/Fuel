"use client";
import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { haptic } from "@/lib/client/api";
import { cn } from "./primitives";

const WIDTH = 88;
/** Only one row is open at a time, like in the iPhone's own lists. */
let closeOther: (() => void) | null = null;

/**
 * iOS-style swipe-left to reveal a red action; keep pulling to do it at once.
 * Vertical scrolling stays native (touch-action: pan-y) and drags starting at
 * the screen's left edge are ignored so the back swipe keeps working. The same
 * action must also exist somewhere a screen reader or keyboard can reach.
 */
export function SwipeRow({ children, actionLabel, onAction, disabled, className, surface = "bg-elevated" }: { children: ReactNode; actionLabel: string; onAction: () => void; disabled?: boolean; className?: string; surface?: string }) {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const g = useRef<{ x0: number; y0: number; base: number; lock: "h" | "v" | null; past: boolean } | null>(null);
  const moved = useRef(false);
  const close = useRef(() => setX(0));

  useEffect(() => {
    if (x === 0) return;
    const mine = close.current;
    if (closeOther !== mine) closeOther?.();
    closeOther = mine;
    // Scrolling away or tapping elsewhere closes it.
    const away = (e: Event) => !box.current?.contains(e.target as Node) && mine();
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      if (closeOther === mine) closeOther = null;
    };
  }, [x]);

  const down = (e: ReactPointerEvent) => {
    moved.current = false;
    if (disabled || e.clientX < 24) return;
    g.current = { x0: e.clientX, y0: e.clientY, base: x, lock: null, past: false };
  };
  const move = (e: ReactPointerEvent) => {
    const s = g.current;
    if (!s) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.lock) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.lock = "h";
        moved.current = true;
        setDragging(true);
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } else if (Math.abs(dy) > 8) s.lock = "v";
    }
    if (s.lock !== "h") return;
    const width = box.current?.offsetWidth ?? 320;
    const to = s.base + dx;
    const past = to < -width * 0.55;
    if (past !== s.past) haptic("select");
    s.past = past;
    // A little give when pulled the wrong way.
    setX(to > 0 ? Math.min(12, to / 6) : Math.max(-width, to));
  };
  const up = () => {
    const s = g.current;
    g.current = null;
    setDragging(false);
    if (s?.lock !== "h") return;
    if (s.past) {
      setX(-(box.current?.offsetWidth ?? 320));
      setTimeout(() => {
        onAction();
        setX(0);
      }, 160);
    } else setX((cur) => (cur < -WIDTH / 2 ? -WIDTH : 0));
  };
  return (
    <div ref={box} className={cn("relative overflow-hidden rounded-2xl", className)}>
      <button
        aria-label={actionLabel}
        aria-hidden={x === 0}
        tabIndex={x === 0 ? -1 : 0}
        onClick={() => {
          setX(0);
          onAction();
        }}
        style={{ width: Math.max(WIDTH, -x) }}
        className={cn("absolute inset-y-0 right-0 flex flex-col items-center justify-center gap-0.5 bg-[#dc2626] text-xs font-semibold text-white", x === 0 && !dragging && "invisible")}
      >
        <Trash2 className="h-5 w-5" />
        {actionLabel}
      </button>
      <div
        onPointerDown={down}
        // With a mouse, a row that is a link would be picked up instead of swiped.
        onDragStart={(e) => e.preventDefault()}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => ((g.current = null), setDragging(false), setX(0))}
        onClickCapture={(e) => {
          if (x !== 0 || moved.current) {
            e.stopPropagation();
            e.preventDefault();
            moved.current = false;
            setX(0);
          }
        }}
        style={{ transform: x ? `translateX(${x}px)` : undefined, touchAction: "pan-y" }}
        className={cn("relative", surface, !dragging && "transition-transform duration-200 ease-out motion-reduce:transition-none")}
      >
        {children}
      </div>
    </div>
  );
}
