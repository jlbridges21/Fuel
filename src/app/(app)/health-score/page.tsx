"use client";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Info, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Card, cn, PageHeader, Skeleton, Tag } from "@/components/ui/primitives";
import { ProgressBar, ProgressRing } from "@/components/ui/rings";
import { api } from "@/lib/client/api";
import { COMPONENT_LABEL, MIN_COVERAGE, SCORE_WEIGHTS, scoreLabel, type ComponentKey, type DayScore } from "@/lib/health-score";

interface ScoreResponse {
  today: DayScore | null;
  week: { score: number | null; days: number; components: Partial<Record<ComponentKey, number>> };
  month: { score: number | null; days: number; components: Partial<Record<ComponentKey, number>> };
}

export default function HealthScorePage() {
  const q = useQuery({ queryKey: ["health-score", "detail"], queryFn: () => api<ScoreResponse>("/api/health-score?days=30") });
  const [how, setHow] = useState(false);
  const t = q.data?.today;
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Point & Eat Health Score" back="/" />
      <div className="space-y-4 px-4 pb-10">
        {q.isLoading || !q.data ? (
          <Skeleton className="h-64" />
        ) : (
          <>
            <Card className="flex flex-col items-center p-6 text-center">
              <ProgressRing value={(t?.overall ?? 0) / 100} size={148} stroke={13} color="var(--primary)" label="Today's score">
                <span className="text-4xl font-extrabold tabular">{t?.overall ?? "–"}</span>
                <span className="text-xs text-fg-muted">/ 100</span>
              </ProgressRing>
              <div className="mt-3 text-lg font-bold">{t?.status === "in_progress" && t.overall === null ? "Today's score is still developing" : scoreLabel(t?.overall ?? null)}</div>
              <div className="mt-1 flex flex-wrap justify-center gap-1.5">
                {t?.status === "in_progress" && <Tag>In progress</Tag>}
                {t && <Tag>{Math.round(t.coverage * 100)}% of areas assessed</Tag>}
              </div>
              <div className="mt-4 grid w-full grid-cols-2 gap-2 text-sm">
                <div className="rounded-2xl bg-muted py-2">
                  <div className="text-xl font-bold tabular">{q.data.week.score ?? "–"}</div>
                  <div className="text-xs text-fg-muted">7-day avg · {q.data.week.days} days</div>
                </div>
                <div className="rounded-2xl bg-muted py-2">
                  <div className="text-xl font-bold tabular">{q.data.month.score ?? "–"}</div>
                  <div className="text-xs text-fg-muted">30-day avg · {q.data.month.days} days</div>
                </div>
              </div>
            </Card>

            <Card className="divide-y divide-line overflow-hidden">
              {(t?.components ?? []).map((c) => (
                <div key={c.key} className="px-4 py-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{COMPONENT_LABEL[c.key]}</span>
                    <span className={cn("text-sm font-bold tabular", c.status !== "assessed" && "font-medium text-fg-subtle")}>{c.status === "assessed" ? `${c.score}/100` : c.status === "pending" ? "In progress" : "Not assessed"}</span>
                  </div>
                  {c.status === "assessed" && <ProgressBar className="mt-1.5" height={5} value={(c.score ?? 0) / 100} />}
                  <p className="mt-1 text-sm text-fg-muted">{c.text}</p>
                </div>
              ))}
            </Card>

            <Link href={`/coach?q=${encodeURIComponent("Why is my Point & Eat Health Score what it is today, and what's one practical thing I could do to improve it?")}`} className="flex items-center justify-center gap-2 rounded-2xl border border-primary/40 py-3 text-sm font-semibold text-primary dark:text-primary-bright">
              <Sparkles className="h-4 w-4" /> Ask Coach to explain
            </Link>

            <Card>
              <button onClick={() => setHow((h) => !h)} className="flex w-full items-center justify-between px-4 py-3.5 font-semibold" aria-expanded={how}>
                How is my score calculated? <ChevronDown className={cn("h-5 w-5 text-fg-subtle transition", how && "rotate-180")} />
              </button>
              {how && (
                <div className="space-y-2 border-t border-line px-4 py-3 text-sm text-fg-muted">
                  <p>The score shows how closely your logged habits match <b>your own</b> targets — it isn&apos;t a medical assessment and isn&apos;t compared with anyone else.</p>
                  <ul className="space-y-1">
                    {(Object.keys(SCORE_WEIGHTS) as ComponentKey[]).map((k) => (
                      <li key={k} className="flex justify-between">
                        <span>{COMPONENT_LABEL[k]}</span>
                        <span className="tabular">{SCORE_WEIGHTS[k]}%</span>
                      </li>
                    ))}
                  </ul>
                  <p>Areas without data (like water if you don&apos;t track it) are left out and the rest are re-weighted — they never count as zero. At least {Math.round(MIN_COVERAGE * 100)}% must be assessed to show a score.</p>
                  <p>Being far under or over your calories both lower alignment. Extra protein, water or exercise beyond your targets doesn&apos;t raise the score. Rest days count as aligned with your plan. Weight trend uses several weeks of weigh-ins and depends on your goal.</p>
                  <p className="flex gap-1.5 text-xs">
                    <Info className="h-3.5 w-3.5 shrink-0" /> During the day, unfinished areas show “in progress” instead of counting against you.
                  </p>
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
