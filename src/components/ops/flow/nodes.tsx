"use client";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { AlertTriangle, CheckCircle2, Clock, DoorOpen, GitBranch, Hourglass, Mail, Smartphone, Zap } from "lucide-react";
import { createContext, useContext, type ComponentType } from "react";
import { cn } from "@/components/ui/primitives";
import { describeNode, NODE_TITLES, type Names } from "@/lib/ops/automations/describe";
import { hasInput, outputHandles, type FlowNode } from "@/lib/ops/automations/graph";
import { fmtNum, fmtPct, safeDiv } from "@/lib/ops/format";

export type RFNode = Node<{ node: FlowNode }, "flow">;

export interface FlowStats {
  waiting: Record<string, number>;
  passed: Record<string, number>;
  branches: Array<{ node_id: string; branch: string; entered: number; goal_met: number }>;
}

/** Decorations the canvas nodes read without being re-created. */
export interface FlowUi {
  names: Names;
  stats: FlowStats | null;
  problems: Record<string, string[]>;
  /** Dry-run path; when set, nodes off the path are dimmed. */
  highlight: Set<string> | null;
}

export const FlowUiContext = createContext<FlowUi>({ names: {}, stats: null, problems: {}, highlight: null });

export const NODE_META: Record<FlowNode["type"], { icon: ComponentType<{ className?: string }>; tone: string; ring: string }> = {
  trigger: { icon: Zap, tone: "bg-primary text-on-primary", ring: "border-primary/50" },
  wait: { icon: Hourglass, tone: "bg-warning/15 text-warning", ring: "border-warning/40" },
  branch: { icon: GitBranch, tone: "bg-[#8b5cf6]/15 text-[#8b5cf6]", ring: "border-[#8b5cf6]/40" },
  send_email: { icon: Mail, tone: "bg-success/15 text-success", ring: "border-success/40" },
  send_push: { icon: Smartphone, tone: "bg-[#0ea5e9]/15 text-[#0ea5e9]", ring: "border-[#0ea5e9]/40" },
  exit: { icon: DoorOpen, tone: "bg-muted text-fg-muted", ring: "border-line" },
};

export function FlowNodeCard({ data, selected }: NodeProps<RFNode>) {
  const ui = useContext(FlowUiContext);
  const n = data.node;
  const meta = NODE_META[n.type];
  const Icon = meta.icon;
  const handles = outputHandles(n);
  const problems = ui.problems[n.id] ?? [];
  const waiting = ui.stats?.waiting[n.id] ?? 0;
  const passed = ui.stats?.passed[n.id] ?? 0;
  const onPath = ui.highlight ? ui.highlight.has(n.id) : null;
  const branchStats = (h: string) => ui.stats?.branches.find((b) => b.node_id === n.id && b.branch === h);

  return (
    <div
      className={cn(
        "relative w-64 rounded-2xl border-2 bg-card text-fg shadow-[var(--shadow)] transition-opacity",
        meta.ring,
        selected && "ring-4 ring-primary/25",
        problems.length > 0 && "border-danger",
        onPath === true && "border-primary ring-4 ring-primary/30",
        onPath === false && "opacity-40",
      )}
      aria-label={`${NODE_TITLES[n.type]}: ${describeNode(n, ui.names)}`}
    >
      {hasInput(n) && <Handle type="target" position={Position.Top} className="!h-3 !w-3 !border-2 !border-card !bg-fg-subtle" />}
      <div className="flex items-start gap-2.5 p-3">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", meta.tone)}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{NODE_TITLES[n.type]}</div>
          <div className="line-clamp-3 text-[13px] leading-snug">{describeNode(n, ui.names)}</div>
        </div>
      </div>
      {(ui.stats || problems.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-1.5 text-[11px]">
          {ui.stats && (
            <>
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-fg-muted" title="Users waiting here now">
                <Clock className="h-3 w-3" aria-hidden /> {fmtNum(waiting)} here
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-fg-muted" title="Users who passed this step (all versions)">
                <CheckCircle2 className="h-3 w-3" aria-hidden /> {fmtNum(passed)} passed
              </span>
            </>
          )}
          {problems.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-1.5 py-0.5 font-medium text-danger" title={problems.join("\n")}>
              <AlertTriangle className="h-3 w-3" aria-hidden /> {problems.length} problem{problems.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
      )}
      {handles.length > 1 && (
        <div className="flex border-t border-line text-[10px] text-fg-muted">
          {handles.map((h) => {
            const s = n.type === "branch" ? branchStats(h.id) : undefined;
            return (
              <div key={h.id} className="min-w-0 flex-1 px-1 pb-2 pt-1 text-center">
                <div className="truncate font-medium">{h.label}</div>
                {s && (
                  <div className="truncate" title="Entered this branch · reached the goal">
                    {fmtNum(s.entered)} · {fmtPct(safeDiv(s.goal_met, s.entered) ?? 0, 0)} conv.
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {handles.map((h, i) => (
        <Handle
          key={h.id}
          id={h.id}
          type="source"
          position={Position.Bottom}
          style={{ left: `${((i + 0.5) / handles.length) * 100}%` }}
          className="!h-3 !w-3 !border-2 !border-card !bg-primary"
          aria-label={h.label ? `${h.label} output` : "Output"}
        />
      ))}
    </div>
  );
}

export const NODE_TYPES_MAP = { flow: FlowNodeCard };
