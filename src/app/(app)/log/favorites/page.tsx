"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Search, Star, Trash2, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { MealThumb } from "@/components/meal/meal-thumb";
import { Button, Card, EmptyState, Field, Input, PageHeader, Segmented, Skeleton, Switch } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { entryTotals, fmt, PORTION_PRESETS, sumNutrients } from "@/lib/nutrition/calc";
import type { FoodEntry, Ingredient } from "@/lib/nutrition/types";

interface Favorite {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  ingredients: Ingredient[];
  is_quick_log: boolean;
  use_count: number;
}

function FavoritesInner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<"favorites" | "recent">(params.get("tab") === "recent" ? "recent" : "favorites");
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={tab === "favorites" ? "Favorites" : "Recent meals"} back />
      <HistoricalBanner />
      <div className="space-y-3 px-4">
        <Segmented value={tab} onChange={setTab} options={[{ value: "favorites", label: "Favorites" }, { value: "recent", label: "Recent" }]} />
        {tab === "favorites" ? <FavoritesList /> : <RecentList />}
      </div>
    </div>
  );
}

function FavoritesList() {
  const router = useRouter();
  const qc = useQueryClient();
  const { localDate } = useLogContext();
  const refresh = useRefreshNutrition();
  const [q, setQ] = useState("");
  const [portionFor, setPortionFor] = useState<Favorite | null>(null);
  const [editing, setEditing] = useState<Favorite | null>(null);
  const [custom, setCustom] = useState("");
  const favs = useQuery({ queryKey: ["favorites"], queryFn: () => api<{ favorites: Favorite[] }>("/api/favorites") });

  const log = async (f: Favorite, multiplier = 1) => {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/favorites/${f.id}/log`, { method: "POST", json: { client_request_id: newRequestId(), local_date: localDate, serving_multiplier: multiplier } });
      haptic("success");
      refresh();
      qc.invalidateQueries({ queryKey: ["favorites"] });
      toast.success(`Logged ${f.name}`, {
        action: {
          label: "Undo",
          onClick: async () => {
            await api(`/api/entries/${res.entry.id}`, { method: "DELETE" }).catch(() => undefined);
            refresh();
          },
        },
      });
      router.push("/");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const list = (favs.data?.favorites ?? []).filter((f) => f.name.toLowerCase().includes(q.toLowerCase()));

  if (favs.isLoading) return <Skeleton className="h-40" />;
  if (!favs.data?.favorites.length)
    return <EmptyState icon={<Star className="h-7 w-7" />} title="No favorites yet" body="Open any logged meal and tap the star to save it here for one-tap logging. No AI cost to repeat." />;

  return (
    <>
      {favs.data.favorites.length > 5 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
          <Input className="pl-11" placeholder="Search favorites" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}
      <div className="space-y-2">
        {list.map((f) => {
          const t = sumNutrients(f.ingredients);
          return (
            <Card key={f.id} className="flex items-center gap-2 p-3">
              <button className="min-w-0 flex-1 text-left" onClick={() => setPortionFor(f)}>
                <div className="flex items-center gap-1.5 truncate font-semibold">
                  {f.is_quick_log && <Zap className="h-3.5 w-3.5 shrink-0 fill-carbs text-carbs" />}
                  {f.name}
                </div>
                <div className="text-xs text-fg-muted tabular">
                  {fmt("calories", t.calories)} cal · {fmt("protein_g", t.protein_g)}g P · {fmt("carbs_g", t.carbs_g)}g C · {fmt("fat_g", t.fat_g)}g F
                </div>
              </button>
              <button onClick={() => setEditing(f)} className="rounded-full p-2 text-fg-subtle hover:bg-muted" aria-label={`Edit ${f.name}`}>
                <Pencil className="h-4 w-4" />
              </button>
              <Button size="sm" onClick={() => log(f)} aria-label={`Quick log ${f.name}`}>
                Log
              </Button>
            </Card>
          );
        })}
      </div>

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

      <Sheet open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} title="Edit favorite">
        {editing && <EditFavorite fav={editing} onDone={() => setEditing(null)} />}
      </Sheet>
    </>
  );
}

function EditFavorite({ fav, onDone }: { fav: Favorite; onDone: () => void }) {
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
      <Button className="w-full" onClick={save} loading={busy} disabled={!name.trim()}>
        Save
      </Button>
      <Button
        variant="ghost"
        className="w-full text-danger"
        onClick={async () => {
          try {
            await api(`/api/favorites/${fav.id}`, { method: "DELETE" });
            qc.invalidateQueries({ queryKey: ["favorites"] });
            onDone();
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }}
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
        <Link href={`/meal/${e.id}`} className="flex min-w-0 flex-1 items-center gap-3">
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
