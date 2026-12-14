"use client";
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { RuleBuilder } from "@/components/ops/rule-builder";
import { Button, Field, Input, Segmented, Select, Switch, Tag, Textarea, cn } from "@/components/ui/primitives";
import { NODE_TITLES } from "@/lib/ops/automations/describe";
import {
  INACTIVITY_EVENTS,
  PROP_OPERATORS,
  SUBSCRIPTION_TRIGGER_EVENTS,
  TIME_UNITS,
  newId,
  type BranchData,
  type FlowNode,
  type PropFilter,
  type TimeUnit,
  type TriggerData,
  type WaitData,
} from "@/lib/ops/automations/graph";
import { EMPTY_GROUP } from "@/lib/ops/conditions";
import { EVENT_NAME_LIST } from "@/lib/ops/event-names";

export interface PickerData {
  templates: Array<{ id: string; name: string; category: string }>;
  segments: Array<{ id: string; name: string }>;
  templatesError?: boolean;
}

const sm = "h-9 rounded-xl px-3 text-sm";

export function EventSelect({ id, value, onChange, placeholder = "Pick an event…" }: { id?: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const groups = [...new Set(EVENT_NAME_LIST.map((e) => e.group))];
  const known = EVENT_NAME_LIST.some((e) => e.name === value);
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={sm}>
      <option value="">{placeholder}</option>
      {!known && value && <option value={value}>{value}</option>}
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {EVENT_NAME_LIST.filter((e) => e.group === g).map((e) => (
            <option key={e.name} value={e.name}>
              {e.label} ({e.name})
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

function NumberInput({ id, value, onChange, min = 1, max = 10000, className }: { id?: string; value: number | undefined; onChange: (v: number) => void; min?: number; max?: number; className?: string }) {
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={value ?? ""}
      onChange={(e) => {
        const v = Math.round(Number(e.target.value));
        if (Number.isFinite(v)) onChange(Math.min(Math.max(v, min), max));
      }}
      className={cn(sm, "w-24", className)}
    />
  );
}

function UnitSelect({ id, value, onChange }: { id?: string; value: TimeUnit; onChange: (u: TimeUnit) => void }) {
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value as TimeUnit)} className={cn(sm, "w-28")}>
      {TIME_UNITS.map((u) => (
        <option key={u} value={u}>
          {u}
        </option>
      ))}
    </Select>
  );
}

const TRIGGER_KINDS: Array<{ value: TriggerData["kind"]; label: string }> = [
  { value: "signed_up", label: "Signs up" },
  { value: "event", label: "An event happens" },
  { value: "segment_entered", label: "Enters a segment" },
  { value: "inactivity", label: "Goes inactive" },
  { value: "subscription", label: "Subscription event" },
  { value: "trial_limit", label: "Trial limit" },
  { value: "onboarding_incomplete", label: "Onboarding not finished" },
];

function defaultTrigger(kind: TriggerData["kind"]): TriggerData {
  switch (kind) {
    case "event":
      return { kind, event: "", filters: [] };
    case "segment_entered":
      return { kind, segment_id: "" };
    case "inactivity":
      return { kind, events: ["app_opened"], days: 3 };
    case "subscription":
      return { kind, event: "started" };
    case "trial_limit":
      return { kind, which: "warning" };
    case "onboarding_incomplete":
      return { kind, hours: 24 };
    default:
      return { kind: "signed_up" };
  }
}

const SUB_LABELS: Record<(typeof SUBSCRIPTION_TRIGGER_EVENTS)[number], string> = {
  started: "Started (became paid)",
  cancelled: "Cancelled",
  billing_issue: "Billing issue",
  expired: "Expired",
  refunded: "Refunded",
  renewal_in_days: "Renews in N days",
};

function TriggerForm({ data, onChange, pickers }: { data: TriggerData; onChange: (d: TriggerData) => void; pickers: PickerData }) {
  const id = useId();
  return (
    <div className="space-y-4">
      <Field label="Start this flow when someone…" htmlFor={`${id}-kind`}>
        <Select id={`${id}-kind`} value={data.kind} onChange={(e) => onChange(defaultTrigger(e.target.value as TriggerData["kind"]))} className={sm}>
          {TRIGGER_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      {data.kind === "event" && (
        <>
          <Field label="Event" htmlFor={`${id}-ev`}>
            <EventSelect id={`${id}-ev`} value={data.event} onChange={(event) => onChange({ ...data, event })} />
          </Field>
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-fg-muted">Only when its properties match (optional)</div>
            <div className="space-y-2">
              {data.filters.map((f, i) => (
                <PropFilterRow
                  key={i}
                  value={f}
                  onChange={(nf) => onChange({ ...data, filters: data.filters.map((x, j) => (j === i ? nf : x)) })}
                  onRemove={() => onChange({ ...data, filters: data.filters.filter((_, j) => j !== i) })}
                />
              ))}
            </div>
            <Button type="button" size="sm" variant="outline" className="mt-2 h-8" onClick={() => onChange({ ...data, filters: [...data.filters, { prop: "", operator: "eq", value: "" }] })} disabled={data.filters.length >= 10}>
              <Plus className="h-4 w-4" aria-hidden /> Property filter
            </Button>
            <p className="mt-1 text-xs text-fg-subtle">Example: scan_completed where scan_number = 10.</p>
          </div>
        </>
      )}
      {data.kind === "segment_entered" && (
        <Field label="Segment" htmlFor={`${id}-seg`} hint="Checked every run (every 5 minutes, facts refresh every 10). Only people who newly enter count — those already in it when the flow goes live don't.">
          <Select id={`${id}-seg`} value={data.segment_id} onChange={(e) => onChange({ ...data, segment_id: e.target.value })} className={sm}>
            <option value="">Pick a segment…</option>
            {pickers.segments.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {data.kind === "inactivity" && (
        <>
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-fg-muted">No activity of these kinds</legend>
            <div className="flex flex-wrap gap-3">
              {INACTIVITY_EVENTS.map((ev) => (
                <label key={ev} className="inline-flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={data.events.includes(ev)}
                    onChange={(e) => onChange({ ...data, events: e.target.checked ? [...data.events, ev] : data.events.filter((x) => x !== ev) })}
                  />
                  {ev}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="For this many days" htmlFor={`${id}-days`} hint="Only people who became inactive recently enter, so turning this on doesn't message long-gone users.">
            <NumberInput id={`${id}-days`} value={data.days} max={365} onChange={(days) => onChange({ ...data, days })} />
          </Field>
        </>
      )}
      {data.kind === "subscription" && (
        <>
          <Field label="Subscription event" htmlFor={`${id}-sub`}>
            <Select id={`${id}-sub`} value={data.event} onChange={(e) => onChange({ kind: "subscription", event: e.target.value as (typeof SUBSCRIPTION_TRIGGER_EVENTS)[number], days: e.target.value === "renewal_in_days" ? 3 : undefined })} className={sm}>
              {SUBSCRIPTION_TRIGGER_EVENTS.map((s) => (
                <option key={s} value={s}>
                  {SUB_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          {data.event === "renewal_in_days" && (
            <Field label="Days before renewal" htmlFor={`${id}-rdays`}>
              <NumberInput id={`${id}-rdays`} value={data.days} max={60} onChange={(days) => onChange({ ...data, days })} />
            </Field>
          )}
        </>
      )}
      {data.kind === "trial_limit" && (
        <Segmented
          size="sm"
          value={data.which}
          onChange={(which) => onChange({ ...data, which })}
          options={[
            { value: "warning", label: "10 scans left" },
            { value: "reached", label: "Used all scans" },
          ]}
        />
      )}
      {data.kind === "onboarding_incomplete" && (
        <Field label="Hours after sign-up" htmlFor={`${id}-hours`}>
          <NumberInput id={`${id}-hours`} value={data.hours} max={24 * 60} onChange={(hours) => onChange({ ...data, hours })} />
        </Field>
      )}
      {data.kind === "signed_up" && <p className="text-sm text-fg-muted">Starts the moment an account is created.</p>}
    </div>
  );
}

function PropFilterRow({ value, onChange, onRemove }: { value: PropFilter; onChange: (f: PropFilter) => void; onRemove: () => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-1.5">
      <label className="sr-only" htmlFor={`${id}-p`}>
        Property
      </label>
      <Input id={`${id}-p`} value={value.prop} placeholder="property" onChange={(e) => onChange({ ...value, prop: e.target.value.trim() })} className={cn(sm, "flex-1")} />
      <label className="sr-only" htmlFor={`${id}-o`}>
        Operator
      </label>
      <Select id={`${id}-o`} value={value.operator} onChange={(e) => onChange({ ...value, operator: e.target.value as PropFilter["operator"] })} className={cn(sm, "w-16 px-2")}>
        {PROP_OPERATORS.map((o) => (
          <option key={o} value={o}>
            {{ eq: "=", neq: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤" }[o]}
          </option>
        ))}
      </Select>
      <label className="sr-only" htmlFor={`${id}-v`}>
        Value
      </label>
      <Input
        id={`${id}-v`}
        value={String(value.value)}
        placeholder="value"
        onChange={(e) => {
          const raw = e.target.value;
          const num = raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
          onChange({ ...value, value: num ?? (raw === "true" ? true : raw === "false" ? false : raw) });
        }}
        className={cn(sm, "flex-1")}
      />
      <button type="button" onClick={onRemove} className="rounded-full p-1.5 text-fg-muted hover:bg-muted" aria-label="Remove filter">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function WaitForm({ data, onChange }: { data: WaitData; onChange: (d: WaitData) => void }) {
  const id = useId();
  return (
    <div className="space-y-4">
      <Segmented
        size="sm"
        value={data.kind}
        onChange={(kind) =>
          onChange(kind === "duration" ? { kind, amount: 1, unit: "days" } : kind === "until_time" ? { kind, hour: 9, minute: 0 } : { kind, event: "", timeout: { amount: 2, unit: "days" } })
        }
        options={[
          { value: "duration", label: "For a while" },
          { value: "until_time", label: "Until a time" },
          { value: "until_event", label: "Until an event" },
        ]}
      />
      {data.kind === "duration" && (
        <div className="flex items-end gap-2">
          <Field label="Wait" htmlFor={`${id}-a`}>
            <NumberInput id={`${id}-a`} value={data.amount} onChange={(amount) => onChange({ ...data, amount })} />
          </Field>
          <Field label="Unit" htmlFor={`${id}-u`}>
            <UnitSelect id={`${id}-u`} value={data.unit} onChange={(unit) => onChange({ ...data, unit })} />
          </Field>
        </div>
      )}
      {data.kind === "until_time" && (
        <Field label="Until this time in their time zone" htmlFor={`${id}-t`} hint="If it's already past that time today, waits until tomorrow.">
          <Input
            id={`${id}-t`}
            type="time"
            value={`${String(data.hour).padStart(2, "0")}:${String(data.minute).padStart(2, "0")}`}
            onChange={(e) => {
              const [h, m] = e.target.value.split(":").map(Number);
              if (Number.isFinite(h) && Number.isFinite(m)) onChange({ ...data, hour: h, minute: m });
            }}
            className={cn(sm, "w-32")}
          />
        </Field>
      )}
      {data.kind === "until_event" && (
        <>
          <Field label="Wait for" htmlFor={`${id}-ev`} hint="Two paths: “Happened” as soon as it happens, “Timed out” if it doesn't.">
            <EventSelect id={`${id}-ev`} value={data.event} onChange={(event) => onChange({ ...data, event })} />
          </Field>
          <div className="flex items-end gap-2">
            <Field label="Give up after" htmlFor={`${id}-ta`}>
              <NumberInput id={`${id}-ta`} value={data.timeout.amount} onChange={(amount) => onChange({ ...data, timeout: { ...data.timeout, amount } })} />
            </Field>
            <Field label="Unit" htmlFor={`${id}-tu`}>
              <UnitSelect id={`${id}-tu`} value={data.timeout.unit} onChange={(unit) => onChange({ ...data, timeout: { ...data.timeout, unit } })} />
            </Field>
          </div>
        </>
      )}
    </div>
  );
}

function BranchForm({ data, onChange, pickers, onBranchRemoved }: { data: BranchData; onChange: (d: BranchData) => void; pickers: PickerData; onBranchRemoved: (branchId: string) => void }) {
  const move = (i: number, d: -1 | 1) => {
    const b = [...data.branches];
    const j = i + d;
    if (j < 0 || j >= b.length) return;
    [b[i], b[j]] = [b[j], b[i]];
    onChange({ branches: b });
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-fg-muted">Checked top to bottom: the first branch whose conditions match wins. Anyone left takes Else.</p>
      {data.branches.map((b, i) => (
        <div key={b.id} className="rounded-xl border border-line p-3">
          <div className="mb-2 flex items-center gap-1.5">
            <Tag tone="primary">{i + 1}</Tag>
            <label className="sr-only" htmlFor={`br-${b.id}`}>
              Branch label
            </label>
            <Input id={`br-${b.id}`} value={b.label} maxLength={60} onChange={(e) => onChange({ branches: data.branches.map((x) => (x.id === b.id ? { ...x, label: e.target.value } : x)) })} className={cn(sm, "flex-1")} placeholder="Label" />
            <button type="button" className="rounded-full p-1.5 hover:bg-muted disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move branch up">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" className="rounded-full p-1.5 hover:bg-muted disabled:opacity-30" disabled={i === data.branches.length - 1} onClick={() => move(i, 1)} aria-label="Move branch down">
              <ArrowDown className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="rounded-full p-1.5 text-danger hover:bg-danger/10"
              onClick={() => {
                onChange({ branches: data.branches.filter((x) => x.id !== b.id) });
                onBranchRemoved(b.id);
              }}
              aria-label={`Remove branch ${b.label || i + 1}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <RuleBuilder value={b.rule} onChange={(rule) => onChange({ branches: data.branches.map((x) => (x.id === b.id ? { ...x, rule } : x)) })} mode="automation" segments={pickers.segments} />
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={data.branches.length >= 10}
        onClick={() => onChange({ branches: [...data.branches, { id: newId("br"), label: `Branch ${data.branches.length + 1}`, rule: EMPTY_GROUP }] })}
      >
        <Plus className="h-4 w-4" aria-hidden /> Add branch
      </Button>
      <div className="rounded-xl border border-dashed border-line px-3 py-2 text-xs text-fg-muted">Else — everyone who matched no branch above.</div>
    </div>
  );
}

function TemplatePicker({ id, value, onChange, pickers }: { id: string; value: string; onChange: (v: string) => void; pickers: PickerData }) {
  const t = pickers.templates.find((x) => x.id === value);
  return (
    <div className="space-y-1.5">
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={sm}>
        <option value="">Pick a template…</option>
        {value && !t && <option value={value}>Missing template ({value.slice(0, 13)}…)</option>}
        {pickers.templates.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name} · {x.category}
          </option>
        ))}
      </Select>
      {pickers.templatesError && <p className="text-xs text-warning">Couldn&apos;t load templates. The list may be incomplete.</p>}
      {t && (
        <div className="flex items-center gap-2 text-xs">
          <Tag tone={t.category === "transactional" ? "neutral" : "primary"}>{t.category}</Tag>
          <Link href={`/templates/${t.id}`} className="inline-flex items-center gap-1 text-primary hover:underline" target="_blank">
            Edit template <ExternalLink className="h-3 w-3" aria-hidden />
          </Link>
        </div>
      )}
    </div>
  );
}

/** Editor for the selected node. */
export function NodePanel({ node, onChange, onDelete, problems, pickers, onBranchRemoved }: { node: FlowNode; onChange: (n: FlowNode) => void; onDelete: () => void; problems: string[]; pickers: PickerData; onBranchRemoved: (branchId: string) => void }) {
  const id = useId();
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{NODE_TITLES[node.type]}</h2>
        <Button type="button" size="sm" variant="ghost" className="h-8 text-danger" onClick={onDelete}>
          <Trash2 className="h-4 w-4" aria-hidden /> Delete step
        </Button>
      </div>
      {problems.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs" aria-live="polite">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {node.type === "trigger" && <TriggerForm data={node.data} onChange={(data) => onChange({ ...node, data })} pickers={pickers} />}
      {node.type === "wait" && <WaitForm data={node.data} onChange={(data) => onChange({ ...node, data })} />}
      {node.type === "branch" && <BranchForm data={node.data} onChange={(data) => onChange({ ...node, data })} pickers={pickers} onBranchRemoved={onBranchRemoved} />}
      {node.type === "send_email" && (
        <Field label="Email template" htmlFor={`${id}-tpl`} hint="Marketing templates respect unsubscribes, caps and quiet hours; transactional ones always send (except to bounced addresses).">
          <TemplatePicker id={`${id}-tpl`} value={node.data.template_id} onChange={(template_id) => onChange({ ...node, data: { template_id } })} pickers={pickers} />
        </Field>
      )}
      {node.type === "send_push" && (
        <div className="space-y-4">
          <Field label="Title" htmlFor={`${id}-pt`}>
            <Input id={`${id}-pt`} value={node.data.title} maxLength={80} onChange={(e) => onChange({ ...node, data: { ...node.data, title: e.target.value } })} className={sm} />
          </Field>
          <Field label="Message" htmlFor={`${id}-pb`}>
            <Textarea id={`${id}-pb`} value={node.data.body} maxLength={240} rows={3} onChange={(e) => onChange({ ...node, data: { ...node.data, body: e.target.value } })} className="text-sm" />
          </Field>
          <Field label="Opens" htmlFor={`${id}-pu`} hint="An app path like / or /log, or a full https:// link.">
            <Input id={`${id}-pu`} value={node.data.url} maxLength={500} onChange={(e) => onChange({ ...node, data: { ...node.data, url: e.target.value.trim() } })} className={sm} />
          </Field>
          <div className="rounded-xl border border-line p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={`${id}-fb`} className="text-sm font-medium">
                Email if the push isn&apos;t opened
              </label>
              <Switch
                id={`${id}-fb`}
                checked={node.data.fallback_email_template_id !== null && node.data.fallback_email_template_id !== undefined}
                onChange={(on) => onChange({ ...node, data: { ...node.data, fallback_email_template_id: on ? "" : null, fallback_after_hours: on ? 24 : null } })}
              />
            </div>
            {node.data.fallback_email_template_id !== null && node.data.fallback_email_template_id !== undefined && (
              <div className="mt-3 space-y-3">
                <Field label="Fallback email" htmlFor={`${id}-fbt`}>
                  <TemplatePicker id={`${id}-fbt`} value={node.data.fallback_email_template_id} onChange={(v) => onChange({ ...node, data: { ...node.data, fallback_email_template_id: v } })} pickers={pickers} />
                </Field>
                <Field label="Hours to wait for a tap" htmlFor={`${id}-fbh`}>
                  <NumberInput id={`${id}-fbh`} value={node.data.fallback_after_hours ?? 24} max={168} onChange={(h) => onChange({ ...node, data: { ...node.data, fallback_after_hours: h } })} />
                </Field>
              </div>
            )}
          </div>
        </div>
      )}
      {node.type === "exit" && <p className="text-sm text-fg-muted">The journey ends here. Every path must reach an Exit.</p>}
    </div>
  );
}
