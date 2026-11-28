"use client";
import { CheckCircle2, Circle, Dumbbell, Flame } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyFeed, FoodFeed } from "@/components/home/food-feed";
import { InstallCard } from "@/components/home/install-card";
import { CalorieCard, MacroCards, NutritionDetails } from "@/components/home/nutrition-cards";
import { WaterCard } from "@/components/home/water-card";
import { WeekStrip } from "@/components/home/week-strip";
import { LogSheet } from "@/components/log/log-sheet";
import { Card, Skeleton } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useDay, useMe, useRefreshNutrition, useSelectedDate } from "@/lib/client/hooks";
import { prettyDate } from "@/lib/dates";
import { dailyTotals } from "@/lib/nutrition/calc";
import { exerciseAdjustment, goalForDate, targetsForDate } from "@/lib/nutrition/goals";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function HomePage() {
  const me = useMe();
  const tz = me.data?.profile.timezone;
  const [date, setDate] = useSelectedDate(tz);
  const day = useDay(me.data ? date : null);
  const refresh = useRefreshNutrition();
  const [logOpen, setLogOpen] = useState(false);

  const totals = useMemo(() => dailyTotals(day.data?.entries ?? []), [day.data?.entries]);
  const goals = me.data?.goals ?? [];
  const targets = date ? targetsForDate(goals, date) : null;
  const goal = date ? goalForDate(goals, date) : null;
  const exerciseCals = (day.data?.exercise ?? []).reduce((s, x) => s + (Number(x.calories) || 0), 0);
  const bonus = exerciseAdjustment(Boolean(goal?.exercise_adjust_enabled), exerciseCals);
  const mode = me.data?.profile.preferences?.calorieDisplay ?? "remaining";
  const loggedDates = useMemo(() => new Set(day.data?.loggedDates ?? []), [day.data?.loggedDates]);
  const today = day.data?.today ?? date ?? "";
  const name = me.data?.profile.display_name?.split(" ")[0];

  if (!me.data || !date) return <HomeSkeleton />;

  return (
    <div className="mx-auto max-w-xl">
      <header className="pt-safe sticky top-0 z-20 bg-bg/90 px-4 pb-2 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-2.5">
          <Image src="/icons/flame-mark.png" alt="" width={30} height={30} priority />
          <div className="min-w-0 flex-1">
            <div className="text-xl font-extrabold leading-tight tracking-tight">Fuel</div>
            <div className="-mt-0.5 truncate text-xs text-fg-muted">{date === today ? `${greeting()}${name ? `, ${name}` : ""}` : prettyDate(date)}</div>
          </div>
          {(day.data?.streak ?? 0) > 0 && (
            <div className="flex items-center gap-1 rounded-full bg-card px-3 py-1.5 text-sm font-bold shadow-[var(--shadow)]" title="Days in a row with at least one meal logged" aria-label={`${day.data!.streak} day logging streak`}>
              <Flame className="h-4 w-4 text-orange-500" /> {day.data!.streak}
            </div>
          )}
        </div>
        <WeekStrip date={date} today={today} loggedDates={loggedDates} onSelect={setDate} />
      </header>

      <div className="space-y-3 px-4 pt-2">
        {date !== today && (
          <button onClick={() => setDate(today)} className="w-full rounded-2xl bg-primary-soft px-4 py-2 text-sm font-semibold text-primary dark:text-primary-bright">
            Viewing {prettyDate(date)} · Back to today
          </button>
        )}

        {day.isLoading ? (
          <>
            <Skeleton className="h-36 rounded-[var(--radius-card)]" />
            <div className="grid grid-cols-3 gap-3">
              <Skeleton className="h-36 rounded-[var(--radius-card)]" />
              <Skeleton className="h-36 rounded-[var(--radius-card)]" />
              <Skeleton className="h-36 rounded-[var(--radius-card)]" />
            </div>
          </>
        ) : day.isError ? (
          <Card className="p-6 text-center text-sm text-fg-muted">
            {errorMessage(day.error)}
            <button className="mt-2 block w-full font-semibold text-primary" onClick={() => day.refetch()}>
              Try again
            </button>
          </Card>
        ) : (
          <>
            {!targets && (
              <Link href="/profile/goals" className="block rounded-2xl border border-dashed border-primary/40 bg-primary-soft/40 px-4 py-3 text-sm font-medium text-primary dark:text-primary-bright">
                Set your daily targets to see what&apos;s remaining →
              </Link>
            )}
            <CalorieCard totals={totals} target={targets?.calories ?? null} exerciseBonus={bonus} mode={mode} />
            <MacroCards totals={totals} targets={targets} mode={mode} />
            <NutritionDetails totals={totals} targets={targets} />
            <WaterCard date={date} water={day.data?.water ?? []} targetMl={targets?.water_ml ?? null} />

            {(day.data?.exercise.length ?? 0) > 0 && (
              <Link href="/progress?tab=exercise" className="block">
                <Card className="flex items-center gap-3 p-4">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-success/10 text-success">
                    <Dumbbell className="h-5 w-5" />
                  </span>
                  <div className="flex-1">
                    <div className="text-[15px] font-semibold">Exercise</div>
                    <div className="text-[13px] text-fg-muted">
                      {day.data!.exercise.length} {day.data!.exercise.length === 1 ? "activity" : "activities"} · ~{Math.round(exerciseCals)} cal (estimate)
                    </div>
                  </div>
                </Card>
              </Link>
            )}

            <InstallCard />

            <div className="flex items-center justify-between px-1 pt-2">
              <h2 className="text-lg font-bold tracking-tight">{date === today ? "Today's food" : "Food log"}</h2>
              {(day.data?.entries.length ?? 0) > 0 && (
                <button
                  className="flex items-center gap-1.5 text-[13px] font-medium text-fg-muted"
                  onClick={async () => {
                    try {
                      await api("/api/day/status", { method: "PUT", json: { date, completed: !day.data?.completed } });
                      refresh();
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                  }}
                  aria-pressed={day.data?.completed}
                >
                  {day.data?.completed ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Circle className="h-4 w-4" />}
                  Done logging
                </button>
              )}
            </div>
            {day.data && day.data.entries.length > 0 ? <FoodFeed entries={day.data.entries} timeZone={tz!} date={date} today={today} /> : <EmptyFeed onLog={() => setLogOpen(true)} />}
          </>
        )}
      </div>
      <LogSheet open={logOpen} onOpenChange={setLogOpen} />
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="mx-auto max-w-xl space-y-3 px-4 pt-16">
      <Skeleton className="h-14" />
      <Skeleton className="h-36 rounded-[var(--radius-card)]" />
      <div className="grid grid-cols-3 gap-3">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
      <Skeleton className="h-20" />
    </div>
  );
}
