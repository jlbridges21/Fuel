"use client";
import { mealHref } from "@/lib/native/flag";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ListPlus, Pencil, Plus, Search, Star, Trash2, Utensils, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { type FavoriteFood, isMeal, MealBuilder } from "@/components/log/meal-builder";
import { MealThumb } from "@/components/meal/meal-thumb";
import { OffCreditFor } from "@/components/ui/off-credit";
import { Button, Card, cn, EmptyState, Field, Input, PageHeader, Segmented, Skeleton, Spinner, Switch } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { SwipeRow } from "@/components/ui/swipe-row";
import { deleteWithUndo, restoreItem } from "@/lib/client/undo";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { postOrQueue } from "@/lib/client/outbox";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { entryTotals, fmt, PORTION_PRESETS, sumNutrients } from "@/lib/nutrition/calc";
import type { FoodEntry } from "@/lib/nutrition/types";

type Favorite = FavoriteFood;
type Tab = "all" | "foods" | "meals" | "recent";
const TABS: Tab[] = ["all", "foods", "meals", "recent"];

function FavoritesInner() {
  const params = useSearchParams();
  const initial = params.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.includes(initial) ? initial : "all");
  return (
    <div className="mx-auto max-w-xl pb-28">
      <PageHeader title={tab === "recent" ? "Recent meals" : tab === "meals" ? "My meals" : "Favorites"} back />
      <HistoricalBanner />
      <div className="space-y-3 px-4">
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "all", label: "All" },
            { value: "foods", label: "Foods" },
            { value: "meals", label: "My meals" },
            { value: "recent", label: "Recent" },
          ]}
        />
        {tab === "recent" ? <RecentList /> : <FavoritesList filter={tab} />}
      </div>
    </div>
  );
}

function FavoritesList({ filter }: { filter: "all" | "foods" | "meals" }) {
  const { localDate } = useLogContext();
  const refresh = useRefreshNutrition();
  const [q, setQ] = useState("");
  const [portionFor, setPortionFor] = useState<Favorite | null>(null);
  const [editing, setEditing] = useState<Favorite | null>(null);
  const [building, setBuilding] = useState<Favorite | "new" | null>(null);
  const [custom, setCustom] = useState("");
  const [logged, setLogged] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const removeFavorite = useRemoveFavorite();
  const favs = useQuery({ queryKey: ["favorites"], queryFn: () => api<{ favorites: Favorite[] }>("/api/favorites") });

  // Logging stays on this page so several saved foods can be added in a row.
  const log = async (f: Favorite, multiplier = 1) => {
    setPortionFor(null);
    setPending((p) => ({ ...p, [f.id]: true }));
    try {
      const res = await postOrQueue<{ entry: FoodEntry }>(`/api/favorites/${f.id}/log`, { client_request_id: newRequestId(), local_date: localDate, serving_multiplier: multiplier }, { label: f.name });
      haptic("success");
      if (res.queued) {
        setLogged((l) => ({ ...l, [f.id]: (l[f.id] ?? 0) + 1 }));
        toast.success(`${f.name} saved offline. It'll sync when you're back online`);
        return;
      }
      refresh();
      // Don't refetch favorites here: they're sorted by last use, and re-sorting
      // mid-session would move rows under the user's finger. Order refreshes next visit.
      setLogged((l) => ({ ...l, [f.id]: (l[f.id] ?? 0) + 1 }));
      toast.success(`Logged ${f.name}`, {
        action: {
          label: "Undo",
          onClick: async () => {
            await api(`/api/entries/${res.data.entry.id}`, { method: "DELETE" }).catch(() => undefined);
            setLogged((l) => ({ ...l, [f.id]: Math.max(0, (l[f.id] ?? 1) - 1) }));
            refresh();
          },
        },
      });
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setPending((p) => ({ ...p, [f.id]: false }));
  };

  const all = favs.data?.favorites ?? [];
  const scoped = all.filter((f) => (filter === "all" ? true : filter === "meals" ? isMeal(f) : !isMeal(f)));
  const list = scoped.filter((f) => f.name.toLowerCase().includes(q.toLowerCase()));
  const loggedCount = Object.values(logged).reduce((a, b) => a + b, 0);

  const createButton = (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-20 mx-auto max-w-xl bg-gradient-to-t from-bg via-bg to-transparent px-4 pt-6">
      {loggedCount > 0 && filter !== "meals" ? (
        <Link href="/" className="mb-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-semibold text-white">
          <Check className="h-5 w-5" /> Done · {loggedCount} logged
        </Link>
      ) : (
        <Button size="lg" variant={filter === "meals" ? "primary" : "outline"} className="mb-3 w-full" onClick={() => setBuilding("new")}>
          <Plus className="h-5 w-5" /> Create meal
        </Button>
      )}
    </div>
  );

  const sheets = (
    <>
      <Sheet open={Boolean(portionFor)} onOpenChange={(o) => !o && setPortionFor(null)} title={portionFor?.name ?? ""} description="How much did you have?">
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            {PORTION_PRESETS.map((p) => (
              <Button key={p.value} variant={p.value === 1 ? "primary" : "secondary"} onClick={() => portionFor && log(portionFor, p.value)}>
                {p.label}× {p.value === 1 ? "serving" : ""}
              </Button>
            ))}
          </div>
          <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), portionFor && Number(custom) > 0 && log(portionFor, Number(custom) / 100))}>
            <Input inputMode="decimal" placeholder="Custom % (e.g. 60)" value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^\d.]/g, ""))} />
            <Button type="submit" disabled={!(Number(custom) > 0)}>
              Log
            </Button>
          </form>
        </div>
      </Sheet>

      <Sheet open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} title={editing && isMeal(editing) ? "Edit meal" : "Edit favorite"}>
        {editing && <EditFavorite onDelete={() => (setEditing(null), removeFavorite(editing))} fav={editing} onDone={() => setEditing(null)} onEditItems={() => (setBuilding(editing), setEditing(null))} />}
      </Sheet>

      <Sheet open={building !== null} onOpenChange={(o) => !o && setBuilding(null)} title={building === "new" ? "Create meal" : "Edit meal items"} description="Combine foods you eat together, like a protein shake, and log them with one tap.">
        {building !== null && <MealBuilder key={building === "new" ? "new" : building.id} initial={building === "new" ? null : building} onDone={() => setBuilding(null)} />}
      </Sheet>
    </>
  );

  if (favs.isLoading) return <Skeleton className="h-40" />;
  if (!scoped.length)
    return (
      <>
        {filter === "meals" ? (
          <EmptyState icon={<Utensils className="h-7 w-7" />} title="No saved meals yet" body="Create a meal from foods you eat together, like your morning protein shake, and log it with one tap." />
        ) : (
          <EmptyState icon={<Star className="h-7 w-7" />} title="No favorites yet" body="Open any logged meal and tap the star to save it here for one-tap logging. Logging it again never uses a scan." />
        )}
        {createButton}
        {sheets}
      </>
    );

  return (
    <>
      {scoped.length > 5 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
          <Input className="pl-11" placeholder="Search favorites" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      {filter !== "meals" && <p className="px-1 text-xs text-fg-muted">Tap + on as many items as you like. They&apos;re logged right away.</p>}
      <div className="space-y-2">
        {list.map((f) => {
          const t = sumNutrients(f.ingredients);
          const count = logged[f.id] ?? 0;
          const meal = isMeal(f);
          return (
            <SwipeRow key={f.id} className="rounded-[var(--radius-card)]" surface="" actionLabel="Delete" onAction={() => removeFavorite(f)}>
            <Card className="flex items-center gap-2 p-3" data-testid="favorite-row">
              <button className="min-w-0 flex-1 text-left" onClick={() => setPortionFor(f)}>
                <div className="flex items-center gap-1.5 truncate font-semibold">
                  {f.is_quick_log && <Zap className="h-3.5 w-3.5 shrink-0 fill-carbs text-carbs" />}
                  <span className="truncate">{f.name}</span>
                </div>
                <div className="text-xs text-fg-muted tabular">
                  {meal && f.ingredients.length > 1 ? `${f.ingredients.length} items · ` : ""}
                  {fmt("calories", t.calories)} cal · {fmt("protein_g", t.protein_g)}g P · {fmt("carbs_g", t.carbs_g)}g C · {fmt("fat_g", t.fat_g)}g F
                </div>
              </button>
              <button onClick={() => setEditing(f)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-subtle hover:bg-muted" aria-label={`Edit ${f.name}`}>
                <Pencil className="h-4 w-4" />
              </button>
              <button
                onClick={() => log(f)}
                disabled={pending[f.id]}
                aria-label={`Quick log ${f.name}`}
                className={cn(
                  "flex h-11 min-w-11 items-center justify-center gap-0.5 rounded-full px-2 font-bold transition active:scale-95 disabled:opacity-60",
                  count ? "bg-success/15 text-success" : "bg-primary text-white",
                )}
              >
                {pending[f.id] ? <Spinner className="h-4 w-4" /> : count ? <><Check className="h-5 w-5" />{count > 1 ? <span className="text-xs">{count}</span> : null}</> : <Plus className="h-5 w-5" />}
              </button>
            </Card>
            </SwipeRow>
          );
        })}
      </div>
      <OffCreditFor ingredients={list.flatMap((f) => f.ingredients)} />
      {createButton}
      {sheets}
    </>
  );
}

/** Remove a favorite, with Undo. */
function useRemoveFavorite() {
  const qc = useQueryClient();
  return (fav: Favorite) =>
    void deleteWithUndo({
      label: `Deleted “${fav.name}”`,
      hide: () => {
        void qc.cancelQueries({ queryKey: ["favorites"] });
        const before = qc.getQueriesData<{ favorites: Favorite[] }>({ queryKey: ["favorites"] });
        for (const [key, d] of before) if (d?.favorites) qc.setQueryData(key, { ...d, favorites: d.favorites.filter((f) => f.id !== fav.id) });
        return () => before.forEach(([key, d]) => qc.setQueryData(key, d));
      },
      remove: () => api(`/api/favorites/${fav.id}`, { method: "DELETE" }),
      restore: () => restoreItem("favorite", fav.id),
      settled: () => qc.invalidateQueries({ queryKey: ["favorites"] }),
    });
}

function EditFavorite({ fav, onDone, onEditItems, onDelete }: { onDelete: () => void; fav: Favorite; onDone: () => void; onEditItems: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(fav.name);
  const [quick, setQuick] = useState(fav.is_quick_log);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/favorites/${fav.id}`, { method: "PATCH", json: { name: name.trim(), is_quick_log: quick } });
      qc.invalidateQueries({ queryKey: ["favorites"] });
      onDone();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <Field label="Name" htmlFor="fav-name">
        <Input id="fav-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
      </Field>
      <label className="flex items-center justify-between rounded-2xl border border-line px-4 py-3">
        <span>
          <span className="block font-medium">Quick Log</span>
          <span className="block text-xs text-fg-muted">Pin to the top for one-tap logging</span>
        </span>
        <Switch checked={quick} onChange={setQuick} label="Quick Log" />
      </label>
      <div className="rounded-2xl bg-muted p-3 text-sm">
        {fav.ingredients.map((i, idx) => (
          <div key={idx} className="flex justify-between py-0.5">
            <span className="truncate">{i.name}</span>
            <span className="text-fg-muted tabular">{fmt("calories", i.calories)} cal</span>
          </div>
        ))}
      </div>
      <OffCreditFor ingredients={fav.ingredients} />
      <Button variant="secondary" className="w-full" onClick={onEditItems}>
        <ListPlus className="h-4 w-4" /> {isMeal(fav) ? "Edit items" : "Turn into a meal (add items)"}
      </Button>
      <Button className="w-full" onClick={save} loading={busy} disabled={!name.trim()}>
        Save
      </Button>
      <Button
        variant="ghost"
        className="w-full text-danger"
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" /> Delete favorite
      </Button>
    </div>
  );
}

function RecentList() {
  const router = useRouter();
  const { localDate } = useLogContext();
  const refresh = useRefreshNutrition();
  const recent = useQuery({ queryKey: ["recent"], queryFn: () => api<{ recent: Array<FoodEntry & { times: number }>; frequent: Array<FoodEntry & { times: number }> }>("/api/recent") });

  const again = async (e: FoodEntry) => {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${e.id}/duplicate`, { method: "POST", json: { client_request_id: newRequestId(), local_date: localDate } });
      haptic("success");
      refresh();
      toast.success(`Logged ${e.name}`, {
        action: {
          label: "Undo",
          onClick: async () => {
            await api(`/api/entries/${res.entry.id}`, { method: "DELETE" }).catch(() => undefined);
            refresh();
          },
        },
      });
      router.push("/");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (recent.isLoading) return <Skeleton className="h-40" />;
  if (!recent.data?.recent.length) return <EmptyState title="No recent meals" body="Meals you log will show up here for quick repeats." />;

  const Row = ({ e }: { e: FoodEntry & { times: number } }) => {
    const t = entryTotals(e);
    return (
      <Card className="flex items-center gap-3 p-2.5">
        <Link href={mealHref(e.id)} className="flex min-w-0 flex-1 items-center gap-3">
          <MealThumb url={e.photo_url} size={48} />
          <div className="min-w-0">
            <div className="truncate font-semibold">{e.name}</div>
            <div className="text-xs text-fg-muted tabular">
              {fmt("calories", t.calories)} cal · {e.local_date}
              {e.times > 1 ? ` · ${e.times}×` : ""}
            </div>
          </div>
        </Link>
        <Button size="sm" variant="secondary" onClick={() => again(e)}>
          Log again
        </Button>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      {recent.data.frequent.length > 0 && (
        <div className="space-y-2">
          <h3 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">Frequent</h3>
          {recent.data.frequent.map((e) => (
            <Row key={`f-${e.id}`} e={e} />
          ))}
        </div>
      )}
      <div className="space-y-2">
        <h3 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">Recent</h3>
        {recent.data.recent.map((e) => (
          <Row key={e.id} e={e} />
        ))}
      </div>
      <OffCreditFor ingredients={[...recent.data.frequent, ...recent.data.recent].flatMap((e) => e.ingredients)} />
    </div>
  );
}

export default function FavoritesPage() {
  return (
    <Suspense>
      <FavoritesInner />
    </Suspense>
  );
}
