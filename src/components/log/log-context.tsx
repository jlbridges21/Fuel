"use client";
import { CalendarDays } from "lucide-react";
import { useMe, useSelectedDate } from "@/lib/client/hooks";
import { prettyDate, todayIn } from "@/lib/dates";

/** Date/time context for a new log: defaults to the date selected on Home. */
export function useLogContext() {
  const me = useMe();
  const tz = me.data?.profile.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [date] = useSelectedDate(tz);
  const today = todayIn(tz);
  const localDate = date ?? today;
  return { localDate, isHistorical: localDate !== today, tz, units: me.data?.profile.units ?? "imperial", me };
}

export function HistoricalBanner() {
  const { localDate, isHistorical } = useLogContext();
  if (!isHistorical) return null;
  return (
    <div className="mx-4 mb-3 flex items-center gap-2 rounded-2xl bg-warning/10 px-3 py-2 text-[13px] font-medium text-warning">
      <CalendarDays className="h-4 w-4" /> Logging for {prettyDate(localDate)}
    </div>
  );
}
