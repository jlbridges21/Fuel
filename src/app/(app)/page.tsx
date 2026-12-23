"use client";
import { CheckCircle2, Circle, Flame } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { TravelPrompt } from "@/components/home/travel-prompt";
import { ScanCards, useScanCards } from "@/components/home/scan-cards";
import { EmptyFeed, FoodFeed } from "@/components/home/food-feed";
import { PendingSync, QuickAdd } from "@/components/home/quick-add";
import { LowScans } from "@/components/billing/paywall";
import { InstallCard } from "@/components/home/install-card";
import { CalorieCard, MacroCards, NutritionDetails } from "@/components/home/nutrition-cards";
import { WaterCard } from "@/components/home/water-card";
import { WeekStrip } from "@/components/home/week-strip";
import { HomeHero, StatusBarBand } from "@/components/home/brand-header";
import { useScanState } from "@/lib/native/scans";
import { LogSheet } from "@/components/log/log-sheet";
import { Card, Skeleton } from "@/components/ui/primitives";
import { useQueryClient } from "@tanstack/react-query";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useDay, useMe, useRefreshNutrition, useSelectedDate, type MeResponse } from "@/lib/client/hooks";
import { prettyDate } from "@/lib/dates";
import { useHeroStatusBar } from "@/lib/client/status-bar";
import { dailyTotals } from "@/lib/nutrition/calc";
import { targetsForDate } from "@/lib/nutrition/goals";
import { ActivityCard, HealthScoreCard, WeightCard } from "@/components/home/health-cards";
import { useAdjustment } from "@/lib/client/use-adjustment";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function HomePage() {
  useHeroStatusBar();
  const me = useMe();
  const tz = me.data?.profile.timezone;
  const [date, setDate] = useSelectedDate(tz);
  const day = useDay(me.data ? date : null);
  const refresh = useRefreshNutrition();
  const [logOpen, setLogOpen] = useState(false);

  const totals = useMemo(() => dailyTotals(day.data?.entries ?? []), [day.data?.entries]);
  const goals = me.data?.goals ?? [];
  const targets = date ? targetsForDate(goals, date) : null;
  const adjustment = useAdjustment(me.data, day.data, date);
  const mode = me.data?.profile.preferences?.calorieDisplay ?? "remaining";
  const qc = useQueryClient();
  // Optimistic toggle; saved to the user's profile so it persists across sessions and devices.
  const toggleMode = () => {
    const next = mode === "remaining" ? "consumed" : "remaining";
    haptic();
    qc.setQueryData<MeResponse>(["me"], (old) => (old ? { ...old, profile: { ...old.profile, preferences: { ...old.profile.preferences, calorieDisplay: next } } } : old));
    api("/api/me", { method: "PATCH", json: { preferences: { calorieDisplay: next } } }).catch(() => {
      qc.invalidateQueries({ queryKey: ["me"] });
      toast.error("Couldn't save your display preference.");
    });
  };
  const scans = useScanCards(day.data?.scans, date ?? "");
  const { fresh } = useScanState();
  // A finished scan takes its card's place, so nothing should slip in above it.
  const justScanned = day.data?.entries.some((e) => fresh[e.id]) ?? false;
  const today = day.data?.today ?? date ?? "";
  const name = me.data?.profile.display_name?.split(" ")[0];

  if (!me.data || !date) return <HomeSkeleton />;

  return (
    <div className="mx-auto max-w-xl">
      <HomeHero
        eyebrow={date === today ? format(parseISO(date), "EEEE, MMMM d") : "Looking back"}
        title={date === today ? `${greeting()}${name ? `, ${name}` : ""}` : prettyDate(date)}
        right={
          (day.data?.streak ?? 0) > 0 && (
            <div className="flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-sm font-bold text-white ring-1 ring-white/25 backdrop-blur" title="Days in a row with at least one meal logged" aria-label={`${day.data!.streak} day logging streak`}>
              <Flame className="h-4 w-4 text-amber-300" /> {day.data!.streak}
            </div>
          )
        }
      >
        <WeekStrip date={date} today={today} onSelect={setDate} tone="brand" />
      </HomeHero>

      <div className="relative z-10 -mt-14 space-y-3 px-4">
        <InstallCard />
        <LowScans />
        {date !== today && (
          <button onClick={() => setDate(today)} className="w-full rounded-2xl bg-card px-4 py-2.5 text-sm font-semibold text-primary shadow-[var(--shadow)] dark:text-primary-bright">
            Viewing {prettyDate(date)} · Back to today
          </button>
        )}

        {day.isLoading ? (
          <>
            <Skeleton className="h-36 rounded-[var(--radius-card)]" />
            <div className="keep-columns grid grid-cols-3 gap-3">
              <Skeleton className="h-36 rounded-[var(--radius-card)]" />
              <Skeleton className="h-36 rounded-[var(--radius-card)]" />
              <Skeleton className="h-36 rounded-[var(--radius-card)]" />
            </div>
          </>
        ) : day.isError && !day.data ? (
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
            <CalorieCard totals={totals} target={targets?.calories ?? null} adjustment={adjustment} mode={mode} onToggle={toggleMode} />
            <MacroCards totals={totals} targets={adjustment ? adjustment.adjusted : targets} mode={mode} />
            <TravelPrompt timeZone={me.data.profile.timezone} />

            <div className="flex items-center justify-between px-1 pt-2">
              <h2 className="font-display text-xl font-bold">{date === today ? "Today's food" : "Food log"}</h2>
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
            <ScanCards cards={scans} timeZone={tz!} onLog={() => setLogOpen(true)} />
            <PendingSync />
            {date === today && today && !scans.length && !justScanned && <QuickAdd today={today} entryCount={day.data?.entries.length ?? 0} />}
            {day.data && day.data.entries.length > 0 ? <FoodFeed entries={day.data.entries} timeZone={tz!} date={date} today={today} /> : !scans.length && <EmptyFeed onLog={() => setLogOpen(true)} />}

            <div className="space-y-3 pt-2">
              {day.data && <ActivityCard me={me.data} day={day.data} date={date} today={today} adjustment={adjustment} />}
              <WaterCard date={date} water={day.data?.water ?? []} targetMl={targets?.water_ml ?? null} />
              {date === today && me.data.profile.preferences.healthScore !== false && <HealthScoreCard />}
              {date === today && me.data.profile.preferences.weightCard !== false && day.data && <WeightCard me={me.data} day={day.data} />}
              <NutritionDetails totals={totals} targets={targets} />
            </div>
          </>
        )}
      </div>
      <LogSheet open={logOpen} onOpenChange={setLogOpen} />
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="mx-auto max-w-xl">
      <div className="hero-surface pt-safe h-[236px] rounded-b-[32px]">
        <StatusBarBand />
      </div>
      <div className="relative -mt-14 space-y-3 px-4">
      <Skeleton className="h-36 rounded-[var(--radius-card)]" />
      <div className="keep-columns grid grid-cols-3 gap-3">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
      <Skeleton className="h-20" />
      </div>
    </div>
  );
}
