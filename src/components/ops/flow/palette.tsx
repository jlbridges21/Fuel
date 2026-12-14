"use client";
import { NODE_TITLES } from "@/lib/ops/automations/describe";
import type { FlowNodeType } from "@/lib/ops/automations/graph";
import { cn } from "@/components/ui/primitives";
import { NODE_META } from "./nodes";

export const DRAG_MIME = "application/x-pe-flow-node";

const ORDER: Array<{ type: FlowNodeType; hint: string }> = [
  { type: "trigger", hint: "What starts the flow" },
  { type: "wait", hint: "Pause for time or an event" },
  { type: "branch", hint: "Split by conditions" },
  { type: "send_email", hint: "Send a template" },
  { type: "send_push", hint: "Send a push" },
  { type: "exit", hint: "End the journey" },
];

/** Click (or press Enter) to add after the selected step; drag onto the canvas to place. */
export function Palette({ onAdd, hasTrigger }: { onAdd: (type: FlowNodeType) => void; hasTrigger: boolean }) {
  return (
    <div className="space-y-1.5">
      <div className="px-1 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">Add a step</div>
      {ORDER.map(({ type, hint }) => {
        const meta = NODE_META[type];
        const Icon = meta.icon;
        const disabled = type === "trigger" && hasTrigger;
        return (
          <button
            key={type}
            type="button"
            draggable={!disabled}
            disabled={disabled}
            title={disabled ? "A flow has exactly one trigger" : `Click to add, or drag onto the canvas`}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_MIME, type);
              e.dataTransfer.effectAllowed = "move";
            }}
            onClick={() => onAdd(type)}
            className={cn("flex w-full items-center gap-2 rounded-xl border border-line bg-card px-2 py-2 text-left hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40", !disabled && "cursor-grab active:cursor-grabbing")}
          >
            <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", meta.tone)}>
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium leading-tight">{NODE_TITLES[type]}</span>
              <span className="block truncate text-[11px] text-fg-muted">{hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
