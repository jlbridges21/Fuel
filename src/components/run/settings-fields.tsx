"use client";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, Card, cn, Input, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useRefreshRun } from "@/lib/client/run";

/** Pill toggle used for multi- and single-select choices. */
export function Chip({ selected, onClick, children, disabled, className }: { selected: boolean; onClick: () => void; children: ReactNode; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium transition active:scale-[0.97] disabled:opacity-50",
        selected ? "border-primary bg-primary-soft text-primary dark:text-primary-bright" : "border-line bg-card text-fg-muted hover:bg-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Multi-select chips over a fixed option list. */
export function ChipGroup<T extends string | number>({ options, value, onChange, max, min = 0, label }: { options: Array<{ value: T; label: ReactNode }>; value: T[]; onChange: (v: T[]) => void; max?: number; min?: number; label?: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <Chip
            key={String(o.value)}
            selected={on}
            onClick={() => {
              if (on) {
                if (value.length <= min) return;
                onChange(value.filter((v) => v !== o.value));
              } else {
                if (max && value.length >= max) return;
                const order = options.map((x) => x.value);
                onChange([...value, o.value].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
              }
            }}
          >
            {o.label}
          </Chip>
        );
      })}
    </div>
  );
}

/** A labelled switch row with an explanation underneath. */
export function SwitchRow({ title, hint, control }: { title: ReactNode; hint?: ReactNode; control: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1">
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-medium">{title}</div>
        {hint && <p className="mt-0.5 text-xs text-fg-muted">{hint}</p>}
      </div>
      {control}
    </div>
  );
}

/** Settings section card with a title, optional intro and a save button. */
export function SettingsCard({ id, title, intro, children, onSave, saving, dirty }: { id?: string; title: string; intro?: ReactNode; children: ReactNode; onSave?: () => void; saving?: boolean; dirty?: boolean }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-2">
      <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">{title}</h2>
      <Card className="space-y-4 p-4">
        {intro && <p className="text-sm text-fg-muted">{intro}</p>}
        {children}
        {onSave && (
          <div className="flex items-center justify-end gap-3 border-t border-line pt-3">
            {dirty && <span className="text-xs text-fg-subtle">Unsaved changes</span>}
            <Button size="sm" onClick={onSave} loading={saving} disabled={!dirty}>
              Save
            </Button>
          </div>
        )}
      </Card>
    </section>
  );
}

/** Optional integer input: empty string → null. */
export function NumberField({ value, onChange, min, max, placeholder, id, suffix, ariaLabel }: { value: number | null | undefined; onChange: (v: number | null) => void; min?: number; max?: number; placeholder?: string; id?: string; suffix?: string; ariaLabel?: string }) {
  return (
    <div className="relative">
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        placeholder={placeholder}
        aria-label={ariaLabel}
        value={value ?? ""}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === "") return onChange(null);
          const n = Math.round(Number(raw));
          if (Number.isFinite(n)) onChange(n);
        }}
        className={suffix ? "pr-14" : undefined}
      />
      {suffix && <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-fg-subtle">{suffix}</span>}
    </div>
  );
}

/** Restore the plan archived by the most recent rebuild. */
export async function restorePreviousPlan(refresh: () => void) {
  try {
    await api("/api/run/plan", { method: "POST", json: { action: "restore_previous" } });
    refresh();
    toast.success("Previous plan restored");
  } catch (e) {
    toast.error(errorMessage(e));
  }
}

/** Rebuild upcoming weeks from current settings; offers an undo toast. Returns true on success. */
export function useRebuildPlan() {
  const refresh = useRefreshRun();
  const [busy, setBusy] = useState(false);
  const rebuild = async (reason: string) => {
    setBusy(true);
    try {
      await api("/api/run/plan", { method: "POST", json: { action: "regenerate", reason } });
      haptic("success");
      refresh();
      toast.success("Plan rebuilt. Your history is kept.", { duration: 10_000, action: { label: "Undo rebuild", onClick: () => void restorePreviousPlan(refresh) } });
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { rebuild, busy };
}

/** Banner offering (never forcing) a rebuild after plan-shaping settings changed. */
export function ReplanBanner({ kind, onDone }: { kind: "plan" | "paces"; onDone: () => void }) {
  const { rebuild, busy } = useRebuildPlan();
  return (
    <Card className="flex gap-3 border-primary/40 bg-primary-soft p-4" role="status">
      <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-primary dark:text-primary-bright" aria-hidden />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold">{kind === "plan" ? "These changes affect your plan. Rebuild upcoming weeks?" : "These changes affect your target paces. Rebuild upcoming weeks with the new paces?"}</p>
        <p className="text-xs text-fg-muted">Completed workouts and your history are kept. Nothing changes until you choose to rebuild, and you can undo it afterwards.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={busy} onClick={async () => (await rebuild(kind === "plan" ? "Settings changed" : "Pace settings changed")) && onDone()}>
            Rebuild upcoming weeks
          </Button>
          <Button size="sm" variant="ghost" onClick={onDone}>
            Not now
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** Bottom-sheet confirmation, optionally requiring a typed word. */
export function ConfirmSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  onConfirm,
  danger,
  typeToConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
  danger?: boolean;
  typeToConfirm?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const blocked = Boolean(typeToConfirm) && typed.trim() !== typeToConfirm;
  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        if (!v) setTyped("");
        onOpenChange(v);
      }}
      title={title}
      description={description}
    >
      <div className="space-y-4">
        {children}
        {typeToConfirm && (
          <div>
            <label htmlFor="confirm-word" className="mb-1.5 block text-[13px] font-medium text-fg-muted">
              Type {typeToConfirm} to confirm
            </label>
            <Input id="confirm-word" autoCapitalize="characters" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            className="flex-1"
            loading={busy}
            disabled={blocked}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
                setTyped("");
              }
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

/** Error card with a retry button. */
export function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card className="flex items-start gap-3 p-4" role="alert">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm">{message}</p>
        {onRetry && (
          <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </Card>
  );
}

export function PageSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy>
      <Skeleton className="h-28" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16" />
      ))}
    </div>
  );
}

/** Safety box shown for injury, pain and illness workflows. */
export function SafetyBox() {
  return (
    <div className="flex gap-3 rounded-2xl border border-danger/40 bg-danger/10 p-4" role="note">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
      <div className="space-y-1 text-sm">
        <p className="font-semibold">Stop exercising and seek urgent medical care if you have:</p>
        <p className="text-fg-muted">chest pain, fainting, severe or unexplained shortness of breath, or you can&apos;t bear weight.</p>
        <p className="text-xs text-fg-muted">Fuel Run adjusts your training. It doesn&apos;t diagnose or treat injuries or illness.</p>
      </div>
    </div>
  );
}
