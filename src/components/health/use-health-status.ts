"use client";
import { useQuery } from "@tanstack/react-query";
import type { ActivitySettings } from "@/lib/activity/adjust";
import { api } from "@/lib/client/api";

export interface HealthStatus {
  integrations: Array<{
    id: string;
    provider: "apple_health" | "garmin" | "strava";
    method: string;
    status: string;
    credential_expires_at: string | null;
    last_success_at: string | null;
    last_attempt_at: string | null;
    last_error: string | null;
    strava?: { includePrivate: boolean; scope: "all" | "public" | null; athleteFirstName: string | null };
  }>;
  credentials: Array<{ id: string; token_hint: string; device_label: string | null; created_at: string; last_used_at: string | null }>;
  latest: Array<{ source: string; local_date: string; active_kcal: number | null; steps: number | null; synced_at: string }>;
  settings: ActivitySettings[];
  shortcut: { url: string | null; name: string };
  appUrl: string | null;
  strava: { available: boolean; retentionDays: number };
  appleHealthRetired: boolean;
}

export function useHealthStatus() {
  return useQuery({ queryKey: ["health-status"], queryFn: () => api<HealthStatus>("/api/health/status"), refetchInterval: (q) => (q.state.data?.integrations.some((i) => i.status === "pending") ? 4000 : false) });
}

