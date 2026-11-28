"use client";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef } from "react";
import { cn } from "@/components/ui/primitives";

export function WeekStrip({ date, today, loggedDates, onSelect }: { date: string; today: string; loggedDates: Set<string>; onSelect: (d: string) => void }) {
  const weekStart = startOfWeek(parseISO(date), { weekStartsOn: 0 });
  const days = Array.from({ length: 7 }, (_, i) => format(addDays(weekStart, i), "yyyy-MM-dd"));
  const touch = useRef<number | null>(null);
  const shiftWeek = (n: number) => {
    const next = format(addDays(parseISO(date), n * 7), "yyyy-MM-dd");
    onSelect(next > today ? today : next);
  };
  const dateInput = useRef<HTMLInputElement>(null);

  return (
    <div
      className="flex items-center gap-1"
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(dx) > 60) shiftWeek(dx > 0 ? -1 : 1);
        touch.current = null;
      }}
    >
      <button onClick={() => shiftWeek(-1)} className="flex h-9 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-muted" aria-label="Previous week">
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div className="grid flex-1 grid-cols-7 gap-1">
        {days.map((d) => {
          const selected = d === date;
          const future = d > today;
          const isToday = d === today;
          return (
            <button
              key={d}
              disabled={future}
              onClick={() => onSelect(d)}
              aria-label={format(parseISO(d), "EEEE, MMMM d")}
              aria-pressed={selected}
              className={cn(
                "flex flex-col items-center rounded-2xl py-1.5 transition disabled:opacity-30",
                selected ? "bg-primary text-white shadow-md shadow-primary/25" : "hover:bg-muted",
              )}
            >
              <span className={cn("text-[11px] font-medium", selected ? "text-white/80" : "text-fg-subtle")}>{format(parseISO(d), "EEEEE")}</span>
              <span className={cn("text-[15px] font-bold tabular", !selected && isToday && "text-primary dark:text-primary-bright")}>{format(parseISO(d), "d")}</span>
              <span className={cn("mt-0.5 h-1 w-1 rounded-full", loggedDates.has(d) ? (selected ? "bg-white" : "bg-primary") : "bg-transparent")} />
            </button>
          );
        })}
      </div>
      <button
        onClick={() => (date >= today ? dateInput.current?.showPicker?.() ?? dateInput.current?.click() : shiftWeek(1))}
        className="relative flex h-9 w-7 items-center justify-center rounded-lg text-fg-subtle hover:bg-muted"
        aria-label={date >= today ? "Pick a date" : "Next week"}
      >
        {date >= today ? <CalendarDays className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
        <input
          ref={dateInput}
          type="date"
          max={today}
          value={date}
          onChange={(e) => e.target.value && onSelect(e.target.value > today ? today : e.target.value)}
          className="pointer-events-none absolute inset-0 opacity-0"
          tabIndex={-1}
          aria-hidden
        />
      </button>
    </div>
  );
}
