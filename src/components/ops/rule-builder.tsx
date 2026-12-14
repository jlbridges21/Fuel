"use client";
import { AlertCircle, FolderPlus, Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import { Button, Input, Select, cn } from "@/components/ui/primitives";
import {
  EVENT_OPERATORS,
  FACT_FIELD_NAMES,
  FACT_FIELDS,
  OPERATOR_LABEL,
  operatorsFor,
  type Condition,
  type EventCondition,
  type FactCondition,
  type FactFieldName,
  type FactOperator,
  type FieldType,
  type Rule,
  type RuleGroup,
} from "@/lib/ops/conditions";
import { EVENT_NAME_LIST } from "@/lib/ops/event-names";
import {
  KIND_LABEL,
  MAX_GROUP_DEPTH,
  appendAt,
  builderProblems,
  changeField,
  changeOperator,
  emptyGroup,
  kindsFor,
  newCondition,
  parseInput,
  parseList,
  removeAt,
  rowProblems,
  updateAt,
  type BuilderMode,
  type ConditionKind,
  type RulePath,
} from "@/lib/ops/rule-builder-model";

export interface RuleBuilderProps {
  value: RuleGroup;
  onChange: (g: RuleGroup) => void;
  /** "segment" = fact/event/segment only; "automation" adds previous-message and since-entry conditions. */
  mode: "segment" | "automation";
  /** Saved segments for the segment picker (exclude the segment being edited). */
  segments?: Array<{ id: string; name: string }>;
  /** Hide the problems summary under the builder (rows still show their own). */
  hideSummary?: boolean;
  disabled?: boolean;
}

const EVENT_OP_LABEL: Record<(typeof EVENT_OPERATORS)[number], string> = {
  did: "happened",
  did_not: "did not happen",
  count_gte: "happened at least",
  count_lte: "happened at most",
};

const MESSAGE_CHECKS: Array<{ value: "opened_previous" | "clicked_previous" | "not_opened_previous" | "not_clicked_previous"; label: string }> = [
  { value: "opened_previous", label: "opened the previous message" },
  { value: "not_opened_previous", label: "did not open the previous message" },
  { value: "clicked_previous", label: "clicked the previous message" },
  { value: "not_clicked_previous", label: "did not click the previous message" },
];

const EVENT_GROUPS = [...new Set(EVENT_NAME_LIST.map((e) => e.group))];

/**
 * Visual editor for the shared rule grammar (src/lib/ops/conditions.ts):
 * nested AND/OR groups (max depth 3), typed condition rows, inline problems.
 * Used by saved segments and automation if/else branches.
 */
export function RuleBuilder({ value, onChange, mode, segments = [], hideSummary, disabled }: RuleBuilderProps) {
  const problems = builderProblems(value, mode);
  return (
    <div className="space-y-3">
      <GroupEditor root={value} path={[]} depth={1} onChange={onChange} mode={mode} segments={segments} disabled={disabled} />
      {!hideSummary && problems.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs" aria-live="polite">
          {problems.map((p) => (
            <li key={p} className="flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
              {p}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface EditorProps {
  root: RuleGroup;
  path: RulePath;
  depth: number;
  onChange: (g: RuleGroup) => void;
  mode: BuilderMode;
  segments: Array<{ id: string; name: string }>;
  disabled?: boolean;
}

function GroupEditor({ root, path, depth, onChange, mode, segments, disabled }: EditorProps) {
  const group = (path.length ? getNode(root, path) : root) as RuleGroup;
  const id = useId();
  const kinds = kindsFor(mode);
  const setOp = (op: "and" | "or") => onChange(updateAt(root, path, (g) => ({ ...(g as RuleGroup), op })));
  const add = (kind: ConditionKind) => onChange(appendAt(root, path, newCondition(kind, { segments })));
  const addGroup = () => onChange(appendAt(root, path, emptyGroup(group.op === "and" ? "or" : "and")));

  return (
    <fieldset className={cn("rounded-2xl border border-line p-3", depth > 1 ? "bg-muted/40" : "bg-card")} disabled={disabled}>
      <legend className="sr-only">{depth === 1 ? "Rules" : `Nested group, level ${depth}`}</legend>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor={`${id}-op`} className="text-fg-muted">
          {depth === 1 ? "Match users where" : "Group: match"}
        </label>
        <Select id={`${id}-op`} value={group.op} onChange={(e) => setOp(e.target.value as "and" | "or")} className="h-8 w-auto rounded-lg py-0 text-sm">
          <option value="and">all of these are true (AND)</option>
          <option value="or">any of these is true (OR)</option>
        </Select>
        {path.length > 0 && (
          <Button type="button" variant="ghost" size="sm" className="ml-auto h-8 px-2 text-danger" onClick={() => onChange(removeAt(root, path))} aria-label="Remove this group">
            <Trash2 className="h-4 w-4" aria-hidden /> Remove group
          </Button>
        )}
      </div>

      {group.conditions.length === 0 && (
        <p className="px-1 py-2 text-xs text-fg-muted">{depth === 1 ? "No conditions yet: this matches every user." : "Empty group: add a condition or remove it."}</p>
      )}

      <ul className="space-y-2">
        {group.conditions.map((c, i) => (
          <li key={i}>
            {i > 0 && <div className="mb-2 pl-2 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{group.op === "and" ? "and" : "or"}</div>}
            {c.type === "group" ? (
              <GroupEditor root={root} path={[...path, i]} depth={depth + 1} onChange={onChange} mode={mode} segments={segments} disabled={disabled} />
            ) : (
              <ConditionRow
                condition={c}
                mode={mode}
                segments={segments}
                onChange={(next) => onChange(updateAt(root, [...path, i], () => next))}
                onRemove={() => onChange(removeAt(root, [...path, i]))}
              />
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-add`} className="sr-only">
          Add a condition
        </label>
        <Select
          id={`${id}-add`}
          value=""
          onChange={(e) => {
            if (e.target.value) add(e.target.value as ConditionKind);
          }}
          className="h-8 w-auto rounded-lg py-0 text-sm"
        >
          <option value="">+ Add condition…</option>
          {kinds.map((k) => (
            <option key={k} value={k} disabled={k === "segment" && !segments.length}>
              {KIND_LABEL[k]}
              {k === "segment" && !segments.length ? " (no saved segments)" : ""}
            </option>
          ))}
        </Select>
        <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => add("fact")}>
          <Plus className="h-4 w-4" aria-hidden /> Condition
        </Button>
        {depth < MAX_GROUP_DEPTH && (
          <Button type="button" variant="ghost" size="sm" className="h-8" onClick={addGroup}>
            <FolderPlus className="h-4 w-4" aria-hidden /> Group
          </Button>
        )}
      </div>
    </fieldset>
  );
}

function getNode(root: RuleGroup, path: RulePath): Rule {
  let node: Rule = root;
  for (const i of path) node = (node as RuleGroup).conditions[i];
  return node;
}

function ConditionRow({ condition, mode, segments, onChange, onRemove }: { condition: Condition; mode: BuilderMode; segments: Array<{ id: string; name: string }>; onChange: (c: Condition) => void; onRemove: () => void }) {
  const id = useId();
  const problems = rowProblems(condition, mode);
  const kinds = kindsFor(mode);
  return (
    <div className={cn("rounded-xl border bg-card p-2", problems.length ? "border-warning/50" : "border-line")}>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-kind`} className="sr-only">
          Condition type
        </label>
        <Select id={`${id}-kind`} value={condition.type} onChange={(e) => onChange(newCondition(e.target.value as ConditionKind, { segments }))} className="h-8 w-auto rounded-lg py-0 text-sm">
          {kinds.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </Select>
        {condition.type === "fact" && <FactEditor c={condition} onChange={onChange} id={id} />}
        {condition.type === "event" && <EventEditor c={condition} onChange={onChange} id={id} />}
        {condition.type === "segment" && (
          <>
            <label htmlFor={`${id}-neg`} className="sr-only">
              In or not in
            </label>
            <Select id={`${id}-neg`} value={condition.negate ? "not" : "in"} onChange={(e) => onChange({ ...condition, negate: e.target.value === "not" })} className="h-8 w-auto rounded-lg py-0 text-sm">
              <option value="in">is in</option>
              <option value="not">is not in</option>
            </Select>
            <label htmlFor={`${id}-seg`} className="sr-only">
              Segment
            </label>
            <Select id={`${id}-seg`} value={condition.segment_id} onChange={(e) => onChange({ ...condition, segment_id: e.target.value })} className="h-8 w-auto min-w-40 rounded-lg py-0 text-sm">
              <option value="">Choose a segment…</option>
              {segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </>
        )}
        {condition.type === "message" && (
          <>
            <label htmlFor={`${id}-msg`} className="sr-only">
              Previous message check
            </label>
            <Select id={`${id}-msg`} value={condition.check} onChange={(e) => onChange({ ...condition, check: e.target.value as typeof condition.check })} className="h-8 w-auto rounded-lg py-0 text-sm">
              {MESSAGE_CHECKS.map((m) => (
                <option key={m.value} value={m.value}>
                  User {m.label}
                </option>
              ))}
            </Select>
          </>
        )}
        {condition.type === "enrollment_event" && (
          <>
            <EventSelect id={`${id}-ee`} value={condition.event} onChange={(event) => onChange({ ...condition, event })} />
            <label htmlFor={`${id}-eeop`} className="sr-only">
              Happened or not
            </label>
            <Select id={`${id}-eeop`} value={condition.operator} onChange={(e) => onChange({ ...condition, operator: e.target.value as "did" | "did_not" })} className="h-8 w-auto rounded-lg py-0 text-sm">
              <option value="did">happened since entering the flow</option>
              <option value="did_not">has not happened since entering</option>
            </Select>
          </>
        )}
        <Button type="button" variant="ghost" size="sm" className="ml-auto h-8 w-8 px-0 text-fg-muted hover:text-danger" onClick={onRemove} aria-label="Remove condition">
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      {problems.length > 0 && (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-warning" role="status">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden /> {problems[0]}
        </p>
      )}
    </div>
  );
}

function EventSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const known = EVENT_NAME_LIST.some((e) => e.name === value);
  return (
    <>
      <label htmlFor={id} className="sr-only">
        Event
      </label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-auto min-w-44 rounded-lg py-0 text-sm">
        {!known && <option value={value}>{value || "Choose an event…"}</option>}
        {EVENT_GROUPS.map((g) => (
          <optgroup key={g} label={g}>
            {EVENT_NAME_LIST.filter((e) => e.group === g).map((e) => (
              <option key={e.name} value={e.name}>
                {e.label}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </>
  );
}

function EventEditor({ c, onChange, id }: { c: EventCondition; onChange: (c: Condition) => void; id: string }) {
  const counted = c.operator === "count_gte" || c.operator === "count_lte";
  return (
    <>
      <EventSelect id={`${id}-ev`} value={c.event} onChange={(event) => onChange({ ...c, event })} />
      <label htmlFor={`${id}-evop`} className="sr-only">
        Event operator
      </label>
      <Select
        id={`${id}-evop`}
        value={c.operator}
        onChange={(e) => {
          const operator = e.target.value as EventCondition["operator"];
          const isCount = operator === "count_gte" || operator === "count_lte";
          onChange({ ...c, operator, count: isCount ? (c.count ?? 1) : undefined });
        }}
        className="h-8 w-auto rounded-lg py-0 text-sm"
      >
        {EVENT_OPERATORS.map((o) => (
          <option key={o} value={o}>
            {EVENT_OP_LABEL[o]}
          </option>
        ))}
      </Select>
      {counted && (
        <>
          <label htmlFor={`${id}-cnt`} className="sr-only">
            Number of times
          </label>
          <Input
            id={`${id}-cnt`}
            type="number"
            min={0}
            value={c.count ?? ""}
            onChange={(e) => onChange({ ...c, count: e.target.value === "" ? undefined : Math.max(0, Math.floor(Number(e.target.value))) })}
            className="h-8 w-20 rounded-lg text-sm"
          />
          <span className="text-sm text-fg-muted">times</span>
        </>
      )}
      <label htmlFor={`${id}-days`} className="text-sm text-fg-muted">
        in the last
      </label>
      <Input
        id={`${id}-days`}
        type="number"
        min={1}
        max={3650}
        placeholder="all time"
        value={c.within_days ?? ""}
        onChange={(e) => {
          const n = Math.floor(Number(e.target.value));
          onChange({ ...c, within_days: e.target.value === "" || !Number.isFinite(n) || n < 1 ? undefined : Math.min(n, 3650) });
        }}
        className="h-8 w-24 rounded-lg text-sm"
      />
      <span className="text-sm text-fg-muted">days</span>
    </>
  );
}

function FactEditor({ c, onChange, id }: { c: FactCondition; onChange: (c: Condition) => void; id: string }) {
  const field = FACT_FIELDS[c.field] as { label: string; type: FieldType; options?: readonly string[] };
  const ops = operatorsFor(field.type);
  return (
    <>
      <label htmlFor={`${id}-field`} className="sr-only">
        Field
      </label>
      <Select id={`${id}-field`} value={c.field} onChange={(e) => onChange(changeField(c, e.target.value as FactFieldName))} className="h-8 w-auto min-w-44 rounded-lg py-0 text-sm">
        {FACT_FIELD_NAMES.map((f) => (
          <option key={f} value={f}>
            {FACT_FIELDS[f].label}
          </option>
        ))}
      </Select>
      <label htmlFor={`${id}-op`} className="sr-only">
        Operator
      </label>
      <Select id={`${id}-op`} value={c.operator} onChange={(e) => onChange(changeOperator(c, e.target.value as FactOperator))} className="h-8 w-auto rounded-lg py-0 text-sm">
        {ops.map((o) => (
          <option key={o} value={o}>
            {OPERATOR_LABEL[o]}
          </option>
        ))}
      </Select>
      <FactValue c={c} field={field} onChange={onChange} id={id} />
    </>
  );
}

function inputType(t: FieldType): string {
  return t === "number" ? "number" : t === "time" ? "date" : "text";
}

function FactValue({ c, field, onChange, id }: { c: FactCondition; field: { label: string; type: FieldType; options?: readonly string[] }; onChange: (c: Condition) => void; id: string }) {
  if (c.operator === "is_set" || c.operator === "is_not_set") return null;
  const label = `${field.label} value`;

  if (field.type === "bool") {
    return (
      <>
        <label htmlFor={`${id}-v`} className="sr-only">
          {label}
        </label>
        <Select id={`${id}-v`} value={String(c.value ?? true)} onChange={(e) => onChange({ ...c, value: e.target.value === "true" })} className="h-8 w-auto rounded-lg py-0 text-sm">
          <option value="true">yes</option>
          <option value="false">no</option>
        </Select>
      </>
    );
  }

  if (c.operator === "between") {
    const pair = Array.isArray(c.value) ? c.value : ["", ""];
    const set = (i: 0 | 1, raw: string) => {
      const next = [...pair] as Array<string | number | boolean>;
      next[i] = parseInput(field.type, raw);
      onChange({ ...c, value: next });
    };
    return (
      <>
        <label htmlFor={`${id}-v0`} className="sr-only">
          {label} from
        </label>
        <Input id={`${id}-v0`} type={inputType(field.type)} value={String(pair[0] ?? "")} onChange={(e) => set(0, e.target.value)} className="h-8 w-32 rounded-lg text-sm" />
        <span className="text-sm text-fg-muted">and</span>
        <label htmlFor={`${id}-v1`} className="sr-only">
          {label} to
        </label>
        <Input id={`${id}-v1`} type={inputType(field.type)} value={String(pair[1] ?? "")} onChange={(e) => set(1, e.target.value)} className="h-8 w-32 rounded-lg text-sm" />
      </>
    );
  }

  if (c.operator === "in" || c.operator === "not_in") {
    const list = Array.isArray(c.value) ? c.value.map(String) : [];
    if (field.options?.length) {
      return (
        <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
          {field.options.map((o) => {
            const on = list.includes(o);
            return (
              <label key={o} className={cn("flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs focus-within:ring-2 focus-within:ring-primary", on ? "border-primary bg-primary-soft text-primary" : "border-line")}>
                <input type="checkbox" className="sr-only" checked={on} onChange={() => onChange({ ...c, value: on ? list.filter((x) => x !== o) : [...list, o] })} />
                {o}
              </label>
            );
          })}
        </div>
      );
    }
    return (
      <>
        <label htmlFor={`${id}-v`} className="sr-only">
          {label} (comma separated)
        </label>
        <Input
          key={list.join(",")}
          id={`${id}-v`}
          defaultValue={list.join(", ")}
          placeholder="a, b, c"
          onBlur={(e) => onChange({ ...c, value: parseList(field.type, e.target.value) })}
          className="h-8 w-48 rounded-lg text-sm"
        />
      </>
    );
  }

  if (field.options?.length && (c.operator === "eq" || c.operator === "neq")) {
    const v = String(c.value ?? "");
    return (
      <>
        <label htmlFor={`${id}-v`} className="sr-only">
          {label}
        </label>
        <Select id={`${id}-v`} value={v} onChange={(e) => onChange({ ...c, value: e.target.value })} className="h-8 w-auto rounded-lg py-0 text-sm">
          {!field.options.includes(v) && <option value={v}>{v || "Choose…"}</option>}
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      </>
    );
  }

  const raw = c.value === undefined || Array.isArray(c.value) ? "" : String(c.value);
  return (
    <>
      <label htmlFor={`${id}-v`} className="sr-only">
        {label}
      </label>
      <Input
        id={`${id}-v`}
        type={inputType(field.type)}
        value={field.type === "time" ? raw.slice(0, 10) : raw}
        onChange={(e) => onChange({ ...c, value: parseInput(field.type, e.target.value) })}
        className="h-8 w-40 rounded-lg text-sm"
      />
    </>
  );
}
