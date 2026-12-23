"use client";
import { mealHref } from "@/lib/native/flag";
import { ArrowLeft, ChevronRight, ExternalLink, Search, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { Button, Card, cn, Input, PageHeader } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { postOrQueue } from "@/lib/client/outbox";
import { CHAINS, itemSlug, RESTAURANT_DATA_RETRIEVED, searchRestaurants, type Chain, type ChainItem } from "@/lib/nutrition/restaurants";
import type { FoodEntry } from "@/lib/nutrition/types";

const PORTIONS = [0.5, 1, 1.5, 2];
const NUTRIENTS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sat_fat_g", "sodium_mg", "cholesterol_mg"] as const;

/** Restaurant mode: chains' own published nutrition, bundled in the app (no AI). */
export default function RestaurantsPage() {
  const router = useRouter();
  const refresh = useRefreshNutrition();
  const { localDate } = useLogContext();
  const [query, setQuery] = useState("");
  const [chain, setChain] = useState<Chain | null>(null);
  const [pick, setPick] = useState<{ chain: Chain; item: ChainItem } | null>(null);
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const results = useMemo(() => searchRestaurants(query), [query]);

  const log = async () => {
    if (!pick) return;
    setBusy(true);
    const { chain: c, item } = pick;
    const ing = {
      name: `${item.name} (${c.name})`,
      quantity: amount,
      unit: item.serving.slice(0, 40) || "serving",
      grams: null,
      ...Object.fromEntries(NUTRIENTS.map((k) => [k, item[k] === null || item[k] === undefined ? null : Math.round(item[k]! * amount * 10) / 10])),
      source: "product_db" as const,
      external_id: `restaurant:${c.id}:${itemSlug(item.name)}`.slice(0, 80),
      confidence: "high" as const,
      note: `${c.name} published nutrition`,
    };
    try {
      const res = await postOrQueue<{ entry: FoodEntry }>(
        "/api/entries",
        { client_request_id: newRequestId(), name: `${item.name} · ${c.name}`.slice(0, 200), local_date: localDate, method: "search", ingredients: [ing] },
        { label: `${item.name} · ${Math.round(item.calories * amount)} cal` },
      );
      haptic("success");
      if (res.queued) {
        // Stay here: changing screens can fail without a connection.
        toast.success("Saved offline — it'll sync when you're back online");
        setPick(null);
        setBusy(false);
        return;
      }
      refresh();
      router.replace(mealHref(res.data.entry.id, { isNew: true }));
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };
  const open = (c: Chain, item: ChainItem) => {
    setAmount(1);
    setPick({ chain: c, item });
  };

  const ItemRow = ({ c, item, showChain }: { c: Chain; item: ChainItem; showChain?: boolean }) => (
    <button type="button" onClick={() => open(c, item)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-muted">
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{item.name}</div>
        <div className="truncate text-xs text-fg-muted">
          {showChain ? `${c.name} · ` : ""}
          {item.serving} · {Math.round(item.protein_g ?? 0)}g P · {Math.round(item.carbs_g ?? 0)}g C · {Math.round(item.fat_g ?? 0)}g F
        </div>
      </div>
      <div className="text-right">
        <div className="font-bold tabular">{Math.round(item.calories)}</div>
        <div className="text-[11px] text-fg-subtle">cal</div>
      </div>
    </button>
  );

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title={chain ? chain.name : "Restaurants"}
        back={chain ? undefined : "/"}
        action={
          chain ? (
            <button onClick={() => setChain(null)} className="rounded-full p-2 hover:bg-muted" aria-label="All restaurants">
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : undefined
        }
      />
      <div className="space-y-4 px-4 pb-10">
        <HistoricalBanner />
        {!chain && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search “big mac”, “chick-fil-a nuggets”…" aria-label="Search restaurants" className="pl-9" />
          </div>
        )}

        {chain ? (
          <>
            <Card className="divide-y divide-line overflow-hidden" data-testid="chain-items">
              {chain.items.map((item) => (
                <ItemRow key={item.name} c={chain} item={item} />
              ))}
            </Card>
            <p className="flex items-start gap-1.5 text-xs text-fg-subtle">
              <span>
                From {chain.name}&apos;s published nutrition{RESTAURANT_DATA_RETRIEVED ? ` (checked ${RESTAURANT_DATA_RETRIEVED})` : ""}. Changes to your order change the numbers.{" "}
                <a href={chain.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline">
                  Source <ExternalLink className="h-3 w-3" />
                </a>
              </span>
            </p>
          </>
        ) : query.trim().length >= 2 ? (
          results.length ? (
            <Card className="divide-y divide-line overflow-hidden" data-testid="restaurant-results">
              {results.map((r) => (
                <ItemRow key={`${r.chain.id}-${r.item.name}`} c={r.chain} item={r.item} showChain />
              ))}
            </Card>
          ) : (
            <p className="px-1 text-sm text-fg-muted">No matches. Try the chain&apos;s name, or use Search Food for everything else.</p>
          )
        ) : (
          <div className="grid grid-cols-2 gap-2" data-testid="chain-grid">
            {CHAINS.map((c) => (
              <button key={c.id} type="button" onClick={() => setChain(c)} className="flex items-center gap-2.5 rounded-2xl border border-line bg-card p-3 text-left transition active:scale-[0.98]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-sm font-bold text-fg-muted">{c.name.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase()}</span>
                <span className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold leading-tight">{c.name}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle max-[389px]:hidden" />
              </button>
            ))}
            {CHAINS.length === 0 && (
              <p className="col-span-2 flex items-center gap-2 text-sm text-fg-muted">
                <Store className="h-4 w-4" /> Restaurant menus are on their way.
              </p>
            )}
          </div>
        )}
      </div>

      <Sheet open={Boolean(pick)} onOpenChange={(o) => !o && setPick(null)} title={pick?.item.name ?? ""} description={pick ? `${pick.chain.name} · ${pick.item.serving}` : undefined}>
        {pick && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-2 text-center">
              {(["calories", "protein_g", "carbs_g", "fat_g"] as const).map((k) => (
                <div key={k} className="rounded-xl bg-muted px-1 py-2">
                  <div className="font-bold tabular">{pick.item[k] === null ? "—" : Math.round((pick.item[k] ?? 0) * amount)}</div>
                  <div className="text-[11px] text-fg-muted">{k === "calories" ? "cal" : `${k[0].toUpperCase()} g`}</div>
                </div>
              ))}
            </div>
            <div className="flex justify-center gap-2" role="group" aria-label="How many">
              {PORTIONS.map((p) => (
                <button key={p} type="button" onClick={() => setAmount(p)} className={cn("rounded-full px-3.5 py-1.5 text-sm font-semibold", amount === p ? "bg-primary text-white" : "bg-muted text-fg-muted")}>
                  {p === 0.5 ? "½" : p === 1.5 ? "1½" : p}×
                </button>
              ))}
            </div>
            <Button size="lg" className="w-full" onClick={log} loading={busy}>
              Log {amount === 1 ? "" : `${amount === 0.5 ? "½" : amount === 1.5 ? "1½" : amount}× `}
              {pick.item.name}
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
