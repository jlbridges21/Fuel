"use client";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Card } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import { formatDistance, formatMinutes, type Units } from "@/lib/run/units";

interface Summary {
  active: boolean;
  paused?: boolean;
  today?: Array<{ id: string; kind: string; type: string; title: string; planned_distance_km: number | null; planned_duration_min: number | null; status: string; suspended: boolean }>;
  race?: { name: string; daysUntil: number } | null;
}

/** Fuel dashboard → Fuel Run link: today's planned run (shown only for Fuel Run users). */
export function RunTodayCard({ units }: { units: Units }) {
  const q = useQuery({ queryKey: ["run", "summary"], queryFn: () => api<Summary>("/api/run/summary"), staleTime: 60_000 });
  if (!q.data?.active) return null;
  const sessions = (q.data.today ?? []).filter((w) => w.kind !== "mobility");
  const run = sessions.find((w) => w.kind === "run" || w.kind === "race");
  return (
    <Link href={run ? `/run/workout/${run.id}` : "/run"} className="block">
      <Card className="flex items-center gap-3 p-4">
        <Image src="/icons/run-mark.png" alt="" width={36} height={36} />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">Fuel Run · today</div>
          {q.data.paused ? (
            <div className="text-[15px] font-semibold">Training plan paused</div>
          ) : run ? (
            <div className="truncate text-[15px] font-semibold">
              {run.title}
              {run.planned_distance_km ? ` — ${formatDistance(run.planned_distance_km, units)}` : run.planned_duration_min ? ` — ${formatMinutes(run.planned_duration_min)}` : ""}
              {run.status === "completed" && " ✓"}
            </div>
          ) : (
            <div className="text-[15px] font-semibold">{sessions.length ? sessions.map((s) => s.title).join(" · ") : "Rest day"}</div>
          )}
          {q.data.race && q.data.race.daysUntil >= 0 && <div className="text-xs text-fg-muted">{q.data.race.name} in {q.data.race.daysUntil} days</div>}
        </div>
        <ChevronRight className="h-4 w-4 text-fg-subtle" />
      </Card>
    </Link>
  );
}
