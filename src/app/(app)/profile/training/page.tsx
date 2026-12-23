"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { CalendarDays, ClipboardPaste, Dumbbell, Footprints, Link2, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, cn, Input, PageHeader, Section, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";

interface TrainingResponse {
  calendar: { provider: string; status: "connected" | "error"; last_synced_at: string | null; last_error: string | null } | null;
  sessions: Array<{ local_date: string; start_at: string | null; title: string; kind: "run" | "strength" | "other"; distance_km: number | null; duration_min: number | null; is_long: boolean }>;
  prefs: { liftDays: number[]; macros: boolean };
  today: string;
}

const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const WEEK_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function ago(iso: string | null) {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

export default function TrainingPage() {
  const me = useMe();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["training"], queryFn: () => api<TrainingResponse>("/api/training") });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["training"] });
    qc.invalidateQueries({ queryKey: ["day"] });
    qc.invalidateQueries({ queryKey: ["me"] });
  };
  const savePrefs = async (training: { liftDays?: number[]; macros?: boolean }) => {
    try {
      await api("/api/me", { method: "PATCH", json: { preferences: { training } } });
      refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!q.data || !me.data) return <Skeleton className="m-4 h-96" />;
  const d = q.data;
  const units = me.data.profile.units;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Training plan" back="/profile" />
      <div className="space-y-5 px-4 pb-10">
        <Card className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold">Training-aware carbs & protein</div>
              <p className="mt-0.5 text-sm text-fg-muted">More carbs the day before and the day of a long run, more protein on lifting days. Your calories stay the same.</p>
            </div>
            <Switch checked={d.prefs.macros} onChange={(v) => savePrefs({ macros: v })} label="Training-aware carbs and protein" />
          </div>
        </Card>

        <Section title="Running plan">
          {d.calendar ? <Connected d={d} units={units} onChange={refresh} /> : <ConnectCalendar onConnected={refresh} />}
        </Section>

        <Section title="Lifting days">
          <Card className="space-y-3 p-4">
            <p className="text-sm text-fg-muted">Tap the days you usually lift. Those days get extra protein.</p>
            <div className="flex justify-between gap-1.5" role="group" aria-label="Lifting days">
              {WEEK.map((w, i) => {
                const on = d.prefs.liftDays.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={on}
                    aria-label={WEEK_FULL[i]}
                    onClick={() => {
                      haptic();
                      savePrefs({ liftDays: on ? d.prefs.liftDays.filter((x) => x !== i) : [...d.prefs.liftDays, i].sort() });
                    }}
                    className={cn("flex h-11 flex-1 items-center justify-center rounded-xl text-sm font-bold transition active:scale-95", on ? "bg-primary text-white" : "bg-muted text-fg-muted")}
                  >
                    {w}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-fg-subtle">Strength workouts from your watch, or logged or planned in Point & Eat, count as lifting days automatically.</p>
          </Card>
        </Section>
      </div>
    </div>
  );
}

function ConnectCalendar({ onConnected }: { onConnected: () => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setUrl(t.trim());
    } catch {
      toast.info("Long-press the box and choose Paste.");
    }
  };
  const connect = async () => {
    setBusy(true);
    try {
      const r = await api<{ sessions: number; upcoming: number }>("/api/training/calendar", { method: "POST", json: { url, provider: "runna" } });
      haptic("success");
      toast.success(r.upcoming ? `Connected · ${r.upcoming} upcoming session${r.upcoming === 1 ? "" : "s"} found` : "Connected · no upcoming sessions yet");
      setUrl("");
      onConnected();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const steps = [
    <>In Runna, tap your <b>profile</b> (top left), then <b>Connected Apps &amp; Devices</b> → <b>Connect Calendar</b>.</>,
    <>Choose <b>Other Calendar</b> and copy the <b>calendar link</b> at the top of the screen.</>,
    <>Paste it below and tap <b>Connect</b>.</>,
  ];
  return (
    <Card className="space-y-4 p-4" data-testid="connect-calendar">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <CalendarDays className="h-5 w-5" />
        </span>
        <div>
          <div className="font-semibold">Add your Runna plan</div>
          <div className="text-sm text-fg-muted">Point & Eat reads your upcoming runs to plan your carbs. One-time setup, about 1 minute.</div>
        </div>
      </div>
      <ol className="space-y-2.5">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-3 text-sm">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span>
            <span className="pt-0.5">{s}</span>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="webcal://… or https://…" aria-label="Calendar link" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <Button variant="secondary" onClick={paste} aria-label="Paste link" className="shrink-0 px-3">
          <ClipboardPaste className="h-4 w-4" />
        </Button>
      </div>
      <Button className="w-full" size="lg" onClick={connect} loading={busy} disabled={url.trim().length < 10}>
        <Link2 className="h-4 w-4" /> Connect
      </Button>
      <p className="text-xs text-fg-subtle">Works with other training apps too, with any calendar link (TrainingPeaks, Google Calendar…) that lists your sessions. Point & Eat only reads it; it never changes your plan.</p>
    </Card>
  );
}

function Connected({ d, units, onChange }: { d: TrainingResponse; units: "imperial" | "metric"; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cal = d.calendar!;
  const sync = async () => {
    setBusy(true);
    try {
      const r = await api<{ synced: boolean; error?: string }>("/api/training/sync", { method: "POST", json: { force: true } });
      if (r.error) toast.error(r.error);
      else toast.success("Plan updated");
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const disconnect = async () => {
    try {
      await api("/api/training/calendar", { method: "DELETE" });
      toast.success("Running plan removed");
      setConfirm(false);
      onChange();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const dist = (km: number) => (units === "imperial" ? `${Math.round((km / 1.609344) * 10) / 10} mi` : `${Math.round(km * 10) / 10} km`);
  const shown = d.sessions.filter((s) => s.kind !== "other");
  return (
    <Card className="space-y-3 p-4" data-testid="calendar-connected">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <CalendarDays className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 font-semibold">
            Runna plan {cal.status === "connected" ? <Tag tone="success">Connected</Tag> : <Tag tone="warning">Needs attention</Tag>}
          </div>
          <div className="text-sm text-fg-muted">Updated {ago(cal.last_synced_at)} · Runna can take a few hours to share changes</div>
        </div>
      </div>
      {cal.status === "error" && cal.last_error && <p className="rounded-xl bg-warning/10 p-2.5 text-sm text-warning">{cal.last_error}</p>}
      <div className="divide-y divide-line rounded-2xl bg-muted/60">
        {shown.length === 0 && <p className="p-3 text-sm text-fg-muted">No runs or lifting sessions in the next two weeks.</p>}
        {shown.slice(0, 10).map((s, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-2.5">
            <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", s.kind === "run" ? "bg-orange-500/10 text-orange-600" : "bg-primary/10 text-primary")}>
              {s.kind === "run" ? <Footprints className="h-4 w-4" /> : <Dumbbell className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{s.title}</div>
              <div className="text-xs text-fg-muted">
                {s.local_date === d.today ? "Today" : format(parseISO(s.local_date), "EEE, MMM d")}
                {s.distance_km ? ` · ${dist(s.distance_km)}` : ""}
                {s.duration_min ? ` · ${Math.round(s.duration_min)} min` : ""}
              </div>
            </div>
            {s.is_long && <Tag tone="primary">Long run</Tag>}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={sync} loading={busy}>
          <RefreshCw className="h-4 w-4" /> Update now
        </Button>
        <Button variant="ghost" className="text-danger" onClick={() => setConfirm(true)}>
          Remove
        </Button>
      </div>
      <Sheet open={confirm} onOpenChange={setConfirm} title="Remove your Runna plan?" description="Point & Eat forgets the calendar link and your upcoming sessions. Your Runna plan isn't affected.">
        <Button variant="danger" className="w-full" onClick={disconnect}>
          Remove plan
        </Button>
      </Sheet>
    </Card>
  );
}
