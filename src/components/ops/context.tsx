"use client";
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/client/api";

export type OpsRole = "owner" | "staff";
export type RangePreset = "today" | "7" | "30" | "month" | "prev_month" | "all" | "custom";

export interface OpsRange {
  range: RangePreset;
  from?: string;
  to?: string;
}

interface OpsContextValue {
  role: OpsRole;
  isOwner: boolean;
  me: { id: string; email: string; name: string | null };
  range: OpsRange;
  setRange: (r: OpsRange) => void;
  compare: boolean;
  setCompare: (v: boolean) => void;
}

const Ctx = createContext<OpsContextValue | null>(null);
const STORAGE_KEY = "ops-range";

export function OpsProvider({ role, me, children }: { role: OpsRole; me: OpsContextValue["me"]; children: ReactNode }) {
  const [range, setRangeState] = useState<OpsRange>({ range: "30" });
  const [compare, setCompare] = useState(true);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a saved preference after mount
      if (saved?.range) setRangeState(saved);
    } catch {
      /* ignore */
    }
  }, []);
  const setRange = useCallback((r: OpsRange) => {
    setRangeState(r);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(r));
    } catch {
      /* ignore */
    }
  }, []);
  const value = useMemo(() => ({ role, isOwner: role === "owner", me, range, setRange, compare, setCompare }), [role, me, range, setRange, compare]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOps(): OpsContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOps must be used inside the admin shell");
  return v;
}

/** "range=30" or "range=custom&from=…&to=…" plus any extra params. */
export function rangeQuery(r: OpsRange, extra: Record<string, string | number | undefined | null> = {}): string {
  const p = new URLSearchParams();
  p.set("range", r.range);
  if (r.range === "custom") {
    if (r.from) p.set("from", r.from);
    if (r.to) p.set("to", r.to);
  }
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
}

/** react-query wrapper for GET /api/ops/... endpoints. */
export function useOpsQuery<T>(key: unknown[], path: string | null, opts: Omit<UseQueryOptions<T>, "queryKey" | "queryFn"> = {}) {
  return useQuery<T>({
    queryKey: ["ops", ...key],
    queryFn: () => api<T>(path!),
    enabled: path !== null && (opts.enabled ?? true),
    staleTime: 30_000,
    ...opts,
  });
}

/** GET an endpoint that takes the global date range: /api/ops/x?range=…&extra… */
export function useRangeQuery<T>(name: string, basePath: string, extra: Record<string, string | number | undefined | null> = {}, opts: Omit<UseQueryOptions<T>, "queryKey" | "queryFn"> = {}) {
  const { range } = useOps();
  const qs = rangeQuery(range, extra);
  return useOpsQuery<T>([name, qs], `${basePath}${basePath.includes("?") ? "&" : "?"}${qs}`, opts);
}
