"use client";
import { useQuery } from "@tanstack/react-query";
import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/lib/client/api";
import type { Achievement } from "@/lib/nutrition/achievement";

export const ACHIEVEMENT_LABEL: Record<Achievement, string> = {
  met: "Calorie goal met",
  missed: "Calorie goal missed",
  insufficient: "Not enough data",
  in_progress: "In progress",
  future: "",
  unjudged: "Not judged (Strava activity expired)",
};

export function useAchievements(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ["achievements", from, to],
    queryFn: () => api<{ days: Record<string, Achievement> }>(`/api/achievements?from=${from}&to=${to}`),
    enabled,
    staleTime: 60_000,
  });
}

/** Small status dot. On the blue selected background it gets a white outline so it stays visible. */
export function AchievementDot({ status, selected }: { status: Achievement | undefined; selected?: boolean }) {
  if (!status || status === "future") return <span className="mt-0.5 h-1.5 w-1.5" aria-hidden />;
  const color = {
    met: "bg-success",
    missed: "bg-danger",
    insufficient: selected ? "bg-white/60" : "bg-fg-subtle/60",
    in_progress: selected ? "bg-white" : "bg-primary",
    unjudged: selected ? "border border-white bg-transparent" : "border border-fg-subtle bg-transparent",
  }[status];
  return <span data-achievement={status} className={cn("mt-0.5 h-1.5 w-1.5 rounded-full", color, selected && (status === "met" || status === "missed") && "ring-[1.5px] ring-white")} aria-hidden />;
}

/** `tone="brand"` styles the strip for the Home hero's brand gradient (white text, white selected pill). */
export function WeekStrip({ date, today, onSelect, tone = "default" }: { date: string; today: string; onSelect: (d: string) => void; tone?: "default" | "brand" }) {
  const onBrand = tone === "brand";
  const arrow = cn("flex h-9 w-7 items-center justify-center rounded-lg", onBrand ? "text-white/80 hover:bg-white/10" : "text-fg-subtle hover:bg-muted");
  const weekStart = startOfWeek(parseISO(date), { weekStartsOn: 0 });
  const days = Array.from({ length: 7 }, (_, i) => format(addDays(weekStart, i), "yyyy-MM-dd"));
  const ach = useAchievements(days[0], days[6]);
  const touch = useRef<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const isCurrentWeek = days.includes(today);
  const shiftWeek = (n: number) => {
    const next = format(addDays(parseISO(date), n * 7), "yyyy-MM-dd");
    onSelect(next > today ? today : next);
  };

  return (
    <>
      <div
        className="flex items-center gap-1"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const dx = e.changedTouches[0].clientX - touch.current;
          if (Math.abs(dx) > 60 && (dx > 0 || !isCurrentWeek)) shiftWeek(dx > 0 ? -1 : 1);
          touch.current = null;
        }}
      >
        <button onClick={() => shiftWeek(-1)} className={arrow} aria-label="Previous week">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="fixed-text grid flex-1 grid-cols-7 gap-1">
          {days.map((d) => {
            const selected = d === date;
            const future = d > today;
            const isToday = d === today;
            const status = ach.data?.days[d];
            return (
              <button
                key={d}
                disabled={future}
                onClick={() => onSelect(d)}
                aria-label={`${format(parseISO(d), "EEEE, MMMM d")}${status && status !== "future" ? ` — ${ACHIEVEMENT_LABEL[status]}` : ""}`}
                aria-pressed={selected}
                data-date={d}
                className={cn(
                  "flex flex-col items-center rounded-2xl py-1.5 transition disabled:opacity-30",
                  onBrand
                    ? selected
                      ? "bg-white text-[#0b2c96] shadow-lg shadow-black/15"
                      : "text-white hover:bg-white/10"
                    : selected
                      ? "bg-primary text-white shadow-md shadow-primary/25"
                      : "hover:bg-muted",
                )}
              >
                <span className={cn("text-[11px] font-medium", onBrand ? (selected ? "text-[#0066f5]" : "text-white/65") : selected ? "text-white/80" : "text-fg-subtle")}>{format(parseISO(d), "EEEEE")}</span>
                <span className={cn("text-[15px] font-bold tabular", !onBrand && !selected && isToday && "text-primary dark:text-primary-bright", onBrand && !selected && isToday && "underline decoration-2 underline-offset-4")}>{format(parseISO(d), "d")}</span>
                {/* On the gradient the unselected days are the "blue background" case, so the dot colours swap. */}
                <AchievementDot status={future ? undefined : status} selected={onBrand ? !selected : selected} />
              </button>
            );
          })}
        </div>
        <button
          onClick={() => (isCurrentWeek ? setPickerOpen(true) : shiftWeek(1))}
          className={arrow}
          aria-label={isCurrentWeek ? "Open calendar" : "Next week"}
        >
          {isCurrentWeek ? <CalendarGlyph /> : <ChevronRight className="h-5 w-5" />}
        </button>
      </div>
      <MonthPicker open={pickerOpen} onOpenChange={setPickerOpen} date={date} today={today} onSelect={(d) => (onSelect(d), setPickerOpen(false))} />
    </>
  );
}

function CalendarGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </svg>
  );
}

export function MonthPicker({ open, onOpenChange, date, today, onSelect }: { open: boolean; onOpenChange: (o: boolean) => void; date: string; today: string; onSelect: (d: string) => void }) {
  const [month, setMonth] = useState(() => startOfMonth(parseISO(date)));
  const from = format(month, "yyyy-MM-dd");
  const to = format(endOfMonth(month), "yyyy-MM-dd");
  const ach = useAchievements(from, to, open);
  const gridStart = startOfWeek(month, { weekStartsOn: 0 });
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const canNext = format(addMonths(month, 1), "yyyy-MM-dd") <= today;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={format(month, "MMMM yyyy")}>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <button onClick={() => setMonth(addMonths(month, -1))} className="rounded-full p-2 hover:bg-muted" aria-label="Previous month">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button onClick={() => (setMonth(startOfMonth(parseISO(today))), onSelect(today))} className="rounded-full bg-primary-soft px-3 py-1 text-sm font-semibold text-primary dark:text-primary-bright">
            Today
          </button>
          <button onClick={() => canNext && setMonth(addMonths(month, 1))} disabled={!canNext} className="rounded-full p-2 hover:bg-muted disabled:opacity-30" aria-label="Next month">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        <div className="fixed-text grid grid-cols-7 text-center text-[11px] font-medium text-fg-subtle">
          {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="fixed-text grid grid-cols-7 gap-1">
          {cells.map((c) => {
            const d = format(c, "yyyy-MM-dd");
            const inMonth = c.getMonth() === month.getMonth();
            const future = d > today;
            const selected = d === date;
            const status = inMonth && !future ? ach.data?.days[d] : undefined;
            return (
              <button
                key={d}
                disabled={future || !inMonth}
                onClick={() => onSelect(d)}
                aria-label={`${format(c, "EEEE, MMMM d")}${status && status !== "future" ? ` — ${ACHIEVEMENT_LABEL[status]}` : ""}`}
                className={cn(
                  "flex h-11 flex-col items-center justify-center rounded-xl text-sm font-semibold tabular transition",
                  !inMonth && "invisible",
                  future && "opacity-30",
                  selected ? "bg-primary text-white" : "hover:bg-muted",
                  !selected && d === today && "text-primary dark:text-primary-bright",
                )}
              >
                {c.getDate()}
                <AchievementDot status={status} selected={selected} />
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 pt-1 text-xs text-fg-muted">
          {(["met", "missed", "in_progress", "insufficient", "unjudged"] as const).map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <AchievementDot status={s} />
              {ACHIEVEMENT_LABEL[s]}
            </span>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
