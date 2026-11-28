"use client";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Keyboard, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FoodQuantityLogger, type ReferenceFood } from "@/components/log/food-quantity";
import { HistoricalBanner } from "@/components/log/log-context";
import { Card, EmptyState, Input, PageHeader, Skeleton, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useDebounced } from "@/lib/client/hooks";
import { fmt } from "@/lib/nutrition/calc";

const RECENT_KEY = "fuel-recent-searches";

export default function SearchPage() {
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<ReferenceFood | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const dq = useDebounced(q.trim(), 350);

  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"));
    } catch {
      /* ignore */
    }
  }, []);

  const results = useQuery({
    queryKey: ["food-search", dq],
    queryFn: () => api<{ results: ReferenceFood[] }>(`/api/foods/search?q=${encodeURIComponent(dq)}`),
    enabled: dq.length >= 2,
    staleTime: 10 * 60_000,
  });

  const choose = (f: ReferenceFood) => {
    setSelected(f);
    const next = [dq, ...recent.filter((r) => r !== dq)].slice(0, 6);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Search food" back />
      <HistoricalBanner />
      <div className="space-y-3 px-4">
        {selected ? (
          <FoodQuantityLogger food={selected} method="search" onCancel={() => setSelected(null)} />
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
              <Input autoFocus className="pl-11 pr-10" placeholder="Search foods, e.g. “greek yogurt”" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search foods" enterKeyHint="search" />
              {q && (
                <button className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-fg-subtle" onClick={() => setQ("")} aria-label="Clear search">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {!dq && recent.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {recent.map((r) => (
                  <button key={r} onClick={() => setQ(r)} className="rounded-full bg-muted px-3 py-1.5 text-sm">
                    {r}
                  </button>
                ))}
              </div>
            )}

            {results.isFetching && (
              <div className="space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-16" />
                ))}
              </div>
            )}
            {results.isError && <p className="text-sm text-danger">{errorMessage(results.error)}</p>}
            {results.data && !results.isFetching && results.data.results.length === 0 && (
              <EmptyState title="No matches" body="Try a simpler term, or enter it manually." action={<Link href="/log/manual" className="font-semibold text-primary">Manual entry</Link>} />
            )}
            {results.data && !results.isFetching && results.data.results.length > 0 && (
              <Card className="divide-y divide-line overflow-hidden">
                {results.data.results.map((r) => (
                  <button key={r.id} onClick={() => choose(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{r.name}</div>
                      <div className="flex items-center gap-1.5 truncate text-xs text-fg-muted">
                        {r.brand && <span className="truncate">{r.brand} ·</span>}
                        <span>{fmt("calories", r.per100g.calories ?? null)} cal / 100 g</span>
                        {r.serving?.text && <span className="truncate">· {r.serving.text}</span>}
                      </div>
                      <div className="mt-0.5 text-[11px] text-fg-subtle tabular">
                        P {fmt("protein_g", r.per100g.protein_g ?? null)}g · C {fmt("carbs_g", r.per100g.carbs_g ?? null)}g · F {fmt("fat_g", r.per100g.fat_g ?? null)}g
                      </div>
                    </div>
                    <Tag>{r.dataType === "Branded" ? "Brand" : "USDA"}</Tag>
                    <ChevronRight className="h-4 w-4 text-fg-subtle" />
                  </button>
                ))}
              </Card>
            )}

            <Link href="/log/manual" className="flex items-center justify-center gap-2 py-3 text-sm font-medium text-fg-muted">
              <Keyboard className="h-4 w-4" /> Can&apos;t find it? Enter manually
            </Link>
            <p className="text-center text-[11px] text-fg-subtle">Data: USDA FoodData Central (public domain).</p>
          </>
        )}
      </div>
    </div>
  );
}
