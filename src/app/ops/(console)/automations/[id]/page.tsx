"use client";
import { useParams } from "next/navigation";
import { useOpsQuery } from "@/components/ops/context";
import { FlowBuilder, type FlowDetail } from "@/components/ops/flow/builder";
import { ErrorNote, OwnerOnly } from "@/components/ops/ui";
import { Skeleton } from "@/components/ui/primitives";

export default function AutomationBuilderPage() {
  return (
    <OwnerOnly what="the automation builder">
      <BuilderPage />
    </OwnerOnly>
  );
}

function BuilderPage() {
  const { id } = useParams<{ id: string }>();
  const q = useOpsQuery<FlowDetail>(["automation", id], `/api/ops/automations/${id}`, { staleTime: 15_000, refetchInterval: 60_000 });

  if (q.error) return <ErrorNote error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-10 w-80" />
        <div className="flex gap-3">
          <Skeleton className="hidden h-[520px] w-44 lg:block" />
          <Skeleton className="h-[520px] flex-1" />
          <Skeleton className="hidden h-[520px] w-[400px] lg:block" />
        </div>
      </div>
    );
  }
  // The editor initialises from the first load; later refetches only refresh counts, status and versions.
  return <FlowBuilder key={id} detail={q.data} onRefetch={() => q.refetch()} />;
}
