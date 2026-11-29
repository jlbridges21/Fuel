"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, cn } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useRefreshRun } from "@/lib/client/run";
import { RPE_SCALE } from "@/lib/run/intensity";

export interface FeedbackValue {
  rpe?: number | null;
  difficulty?: number | null;
  energy?: "low" | "normal" | "high" | null;
  fatigue?: "fresh" | "normal" | "unusual" | "very" | null;
  pain?: "none" | "mild" | "affecting" | "stopped" | null;
  pain_detail?: string | null;
  sleep?: "poor" | "ok" | "good" | null;
  context?: string[];
  notes?: string | null;
}

function Chips<T extends string | number>({ label, value, onChange, options }: { label: string; value: T | null | undefined; onChange: (v: T | null) => void; options: Array<{ value: T; label: string }> }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium text-fg-muted">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(value === o.value ? null : o.value)} className={cn("min-h-10 rounded-full border px-3.5 text-sm font-medium transition", value === o.value ? "border-primary bg-primary-soft text-primary dark:text-primary-bright" : "border-line bg-card text-fg")}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const CONTEXT = [
  ["heat", "Heat"],
  ["cold", "Cold"],
  ["wind", "Wind"],
  ["rain", "Rain"],
  ["hills", "Hills"],
  ["treadmill", "Treadmill"],
  ["illness", "Unwell"],
  ["stress", "Stress"],
  ["travel", "Travel"],
] as const;

/**
 * Short post-workout feedback. Everything is optional — skipped answers stay
 * unknown (never assumed to be "fine").
 */
export function FeedbackForm({ value, onChange, compact }: { value: FeedbackValue; onChange: (v: FeedbackValue) => void; compact?: boolean }) {
  const [more, setMore] = useState(false);
  const set = (patch: Partial<FeedbackValue>) => onChange({ ...value, ...patch });
  const rpe = value.rpe ?? null;
  const info = rpe ? RPE_SCALE[rpe - 1] : null;
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <label htmlFor="rpe" className="text-[13px] font-medium text-fg-muted">
            Effort (1–10)
          </label>
          <span className="text-sm font-semibold">{info ? `${rpe} · ${info.label}` : "Not set"}</span>
        </div>
        <input id="rpe" type="range" min={1} max={10} step={1} value={rpe ?? 5} onChange={(e) => set({ rpe: Number(e.target.value) })} className={cn("w-full accent-[var(--primary)]", rpe === null && "opacity-50")} aria-valuetext={info ? `${rpe}, ${info.label}: ${info.text}` : "not set"} />
        <p className="mt-0.5 text-xs text-fg-subtle">{info ? info.text : "Drag to rate how hard it felt overall."}</p>
      </div>
      <Chips label="Compared with what you expected" value={value.difficulty ?? null} onChange={(v) => set({ difficulty: v })} options={[{ value: -2, label: "Much easier" }, { value: -1, label: "Slightly easier" }, { value: 0, label: "As expected" }, { value: 1, label: "Slightly harder" }, { value: 2, label: "Much harder" }]} />
      <Chips label="Fatigue" value={value.fatigue ?? null} onChange={(v) => set({ fatigue: v })} options={[{ value: "fresh", label: "Fresh" }, { value: "normal", label: "Normal training fatigue" }, { value: "unusual", label: "Unusually tired" }, { value: "very", label: "Very fatigued" }]} />
      <Chips label="Pain or discomfort" value={value.pain ?? null} onChange={(v) => set({ pain: v })} options={[{ value: "none", label: "None" }, { value: "mild", label: "Mild discomfort" }, { value: "affecting", label: "Pain affected the run" }, { value: "stopped", label: "Significant / had to stop" }]} />
      {(value.pain === "affecting" || value.pain === "stopped") && (
        <div className="rounded-2xl bg-warning/10 p-3 text-sm">
          <p className="font-semibold text-warning">Look after yourself</p>
          <p className="mt-1 text-fg-muted">Fuel Run will ease off hard sessions. If pain persists or worsens, get it checked by a healthcare professional. Seek urgent care for chest pain, fainting, severe breathlessness or if you can&apos;t bear weight.</p>
          <input className="mt-2 h-11 w-full rounded-xl border border-line bg-elevated px-3 text-base" placeholder="Where / what kind of pain? (optional)" maxLength={300} value={value.pain_detail ?? ""} onChange={(e) => set({ pain_detail: e.target.value || null })} aria-label="Pain details (optional)" />
        </div>
      )}
      {!compact && (
        <>
          <button type="button" className="text-sm font-semibold text-primary dark:text-primary-bright" onClick={() => setMore((m) => !m)} aria-expanded={more}>
            {more ? "Hide extra details" : "Add more context (optional)"}
          </button>
          {more && (
            <div className="space-y-4">
              <Chips label="Energy" value={value.energy ?? null} onChange={(v) => set({ energy: v })} options={[{ value: "low", label: "Low" }, { value: "normal", label: "Normal" }, { value: "high", label: "High" }]} />
              <Chips label="Sleep last night" value={value.sleep ?? null} onChange={(v) => set({ sleep: v })} options={[{ value: "poor", label: "Poor" }, { value: "ok", label: "OK" }, { value: "good", label: "Good" }]} />
              <fieldset>
                <legend className="mb-1.5 text-[13px] font-medium text-fg-muted">Conditions</legend>
                <div className="flex flex-wrap gap-2">
                  {CONTEXT.map(([k, l]) => {
                    const on = (value.context ?? []).includes(k);
                    return (
                      <button key={k} type="button" aria-pressed={on} onClick={() => set({ context: on ? (value.context ?? []).filter((x) => x !== k) : [...(value.context ?? []), k] })} className={cn("min-h-10 rounded-full border px-3.5 text-sm font-medium", on ? "border-primary bg-primary-soft text-primary dark:text-primary-bright" : "border-line bg-card")}>
                        {l}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <textarea className="w-full rounded-2xl border border-line bg-elevated px-4 py-3 text-base" rows={2} maxLength={1000} placeholder="Notes (optional)" value={value.notes ?? ""} onChange={(e) => set({ notes: e.target.value || null })} aria-label="Notes" />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const hasFeedback = (f: FeedbackValue) => Object.entries(f).some(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length) && v !== "");

/** Quick feedback for a logged result. */
export function FeedbackSheet({ resultId, onClose }: { resultId: string | null; onClose: () => void }) {
  const refresh = useRefreshRun();
  const [fb, setFb] = useState<FeedbackValue>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!resultId) return;
    setBusy(true);
    try {
      const r = await api<{ adjustments: { applied: number; proposed: number } }>(`/api/run/results/${resultId}`, { method: "PATCH", json: { feedback: fb } });
      toast.success(r.adjustments.applied || r.adjustments.proposed ? "Thanks — Fuel Run updated your plan" : "Thanks for the feedback");
      refresh();
      setFb({});
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <Sheet open={Boolean(resultId)} onOpenChange={(o) => !o && onClose()} title="How did it feel?" description="All optional — skipped answers stay unknown.">
      <FeedbackForm value={fb} onChange={setFb} />
      <Button className="mt-5 w-full" size="lg" onClick={save} loading={busy} disabled={!hasFeedback(fb)}>
        Save feedback
      </Button>
    </Sheet>
  );
}

