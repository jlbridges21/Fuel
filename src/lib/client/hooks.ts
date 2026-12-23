"use client";
import type { AiConsentState } from "../consent-info";
import type { TrainingDay } from "@/lib/nutrition/fueling";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { ActivitySettings } from "@/lib/activity/adjust";
import type { AppSettings } from "@/lib/ai/settings";
import { todayIn } from "@/lib/dates";
import type { GoalRow } from "@/lib/nutrition/goals";
import type { FoodEntry } from "@/lib/nutrition/types";
import type { ScanView } from "@/lib/scan-types";
import type { SubscriptionView } from "@/lib/subscription-types";
import { api } from "./api";

export interface MeResponse {
  stravaRetentionDays?: number;
  /** Plan and free-trial scans; remaining is null when unlimited. */
  plan?: { plan: "trial" | "monthly" | "annual" | "comp"; limit: number | null; used: number; remaining: number | null; subscription?: SubscriptionView | null };
  /** Admins only: unread feedback/support messages. */
  supportUnread?: number;
  profile: {
    id: string;
    email: string;
    display_name: string | null;
    role: "user" | "super_admin";
    units: "imperial" | "metric";
    theme: "system" | "light" | "dark";
    timezone: string;
    onboarding_completed: boolean;
    preferences: {
      calorieDisplay?: "remaining" | "consumed";
      logButtonAction?: "sheet" | "camera";
      personalization?: boolean;
      learnFromCorrections?: boolean;
      training?: { liftDays?: number[]; macros?: boolean };
      goalAnswers?: { dailyLife?: "sitting" | "some" | "on_feet" | "physical"; runDaysPerWeek?: number; eatingStyle?: "balanced" | "high_protein" | "lower_carb"; pace?: "gentle" | "steady" | "faster" };
      adaptiveRecommendations?: boolean;
      installDismissed?: boolean;
      lastLogMethod?: string;
      notificationsIntroSeen?: boolean;
      healthScore?: boolean;
      workoutCheckin?: boolean;
      weightCard?: boolean;
      connectCardDismissed?: boolean;
    };
  };
  health: {
    birth_date: string | null;
    sex: "male" | "female" | null;
    height_cm: number | null;
    starting_weight_kg: number | null;
    target_weight_kg: number | null;
    activity_level: string | null;
    goal: string | null;
    rate_kg_per_week: number | null;
    exercise_days_per_week: number | null;
    dietary_preferences: string[];
    protein_priority: "standard" | "high";
  } | null;
  goals: GoalRow[];
  activitySettings: ActivitySettings[];
  ai: { features: Partial<Record<keyof AppSettings["features"], boolean>>; budgetBlocked: boolean; budgetUsed?: number; budgetResetsAt: string | null; consent: AiConsentState; maxPhotos: number; maxRecordingSeconds: number };
  auth: { hasPassword: boolean; apple: boolean; privateEmail: boolean; termsNeeded: boolean };
  integrations: { push: boolean; nativePush: boolean; vapidPublicKey: string | null; transcription: boolean };
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api<MeResponse>("/api/me"),
    staleTime: 60_000,
  });
}

export interface WorkoutRow {
  id: string;
  activity: string;
  status: "planned" | "completed" | "cancelled";
  duration_min: number | null;
  distance_km: number | null;
  intensity: "light" | "moderate" | "vigorous" | null;
  calories: number | null;
  calories_source: "manual" | "estimate" | "imported";
  estimate: { label?: string; low?: number; high?: number; weightKg?: number; bodyWeightSource?: string } | null;
  source: "manual" | "apple_health" | "garmin" | "strava";
  external_id: string | null;
  source_meta: { sportLabel?: string | null; device?: string | null; garminActivityId?: string | null; private?: boolean } | null;
  matched_entry_id: string | null;
  override_kcal: number | null;
  excluded: boolean;
  logged_at: string;
  local_date: string;
  note: string | null;
}

export interface DuplicatePair {
  id: string;
  manual_id: string;
  imported_id: string;
  confidence: "high" | "uncertain";
  status: "auto" | "pending" | "resolved";
  resolution: "keep_imported" | "keep_manual" | "keep_both" | null;
  notified: boolean;
}

export interface DayResponse {
  date: string;
  today: string;
  entries: FoodEntry[];
  water: Array<{ id: string; amount_ml: number; logged_at: string }>;
  exercise: WorkoutRow[];
  imported: Array<{ source: "apple_health" | "garmin" | "strava"; local_date: string; active_kcal: number | null; resting_kcal: number | null; steps: number | null; exercise_min: number | null; distance_km: number | null; synced_at: string }>;
  plan: { plan: "rest" | "workout" | "unsure" | null; dismissed: boolean; override_kcal: number | null } | null;
  weights: Array<{ weight_kg: number; local_date: string; source: string }>;
  integrations: Array<{ provider: "apple_health" | "garmin" | "strava"; status: string; last_success_at: string | null; error: boolean }>;
  duplicates: DuplicatePair[];
  /** Photos being analyzed, or needing something from the person. */
  scans?: ScanView[];
  completed: boolean;
  loggedDates: string[];
  streak: number;
  /** Training today/tomorrow for training-aware macros (null days have no training). */
  training?: { today: TrainingDay | null; tomorrow: TrainingDay | null };
}

export function useDay(date: string | null) {
  return useQuery({
    queryKey: ["day", date],
    queryFn: () => api<DayResponse>(`/api/day?date=${date}`),
    enabled: Boolean(date),
    staleTime: 15_000,
  });
}

// ---- Selected date (shared across screens, persisted for the session) ----------

const DATE_KEY = "fuel-selected-date";
const listeners = new Set<() => void>();
let selectedDate: string | null = null;

function readStored(): string | null {
  try {
    return sessionStorage.getItem(DATE_KEY);
  } catch {
    return null;
  }
}

/** The next person to sign in starts on today. */
export function resetSelectedDate() {
  selectedDate = null;
  listeners.forEach((l) => l());
}

/** Pass today's date so that "today" isn't remembered as a day: the app may stay open past midnight. */
export function setSelectedDate(d: string, today?: string) {
  const day = d === today ? null : d;
  selectedDate = day;
  try {
    if (day) sessionStorage.setItem(DATE_KEY, day);
    else sessionStorage.removeItem(DATE_KEY);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

export function useSelectedDate(timeZone: string | undefined): [string | null, (d: string) => void] {
  const tz = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const value = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      // Moves on to the new day by itself, at midnight or when coming back to the app the next morning.
      const clock = window.setInterval(cb, 20_000);
      document.addEventListener("visibilitychange", cb);
      return () => {
        listeners.delete(cb);
        window.clearInterval(clock);
        document.removeEventListener("visibilitychange", cb);
      };
    },
    () => selectedDate ?? readStored() ?? todayIn(tz),
    () => null,
  );
  const set = useCallback((d: string) => setSelectedDate(d, todayIn(tz)), [tz]);
  return [value ?? todayIn(tz), set];
}

/** Invalidate all queries affected by a food/water change. */
export function useRefreshNutrition() {
  const qc = useQueryClient();
  return useCallback(() => {
    qc.invalidateQueries({ queryKey: ["day"] });
    qc.invalidateQueries({ queryKey: ["progress"] });
    qc.invalidateQueries({ queryKey: ["recent"] });
    qc.invalidateQueries({ queryKey: ["achievements"] });
    qc.invalidateQueries({ queryKey: ["health-score"] });
    qc.invalidateQueries({ queryKey: ["activity-history"] });
  }, [qc]);
}

export function useOnline() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}
