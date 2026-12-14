"use client";
import { cn } from "@/components/ui/primitives";

export type FlowStatus = "draft" | "active" | "paused" | "archived";

const STYLES: Record<FlowStatus, string> = {
  active: "bg-success/10 text-success",
  paused: "bg-warning/10 text-warning",
  draft: "bg-muted text-fg-muted",
  archived: "bg-muted text-fg-subtle line-through",
};
const LABEL: Record<FlowStatus, string> = { active: "Active", paused: "Paused", draft: "Draft", archived: "Archived" };

export function FlowStatusPill({ status, className }: { status: FlowStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold", STYLES[status], className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", status === "active" ? "bg-success" : status === "paused" ? "bg-warning" : "bg-fg-subtle")} aria-hidden />
      {LABEL[status]}
    </span>
  );
}
