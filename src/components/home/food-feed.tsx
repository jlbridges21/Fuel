"use client";
import { mealHref } from "@/lib/native/flag";
import { Copy, MoreHorizontal, Pencil, Star, Trash2, Utensils } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useEntryActions } from "@/components/meal/entry-actions";
import { MealThumb } from "@/components/meal/meal-thumb";
import { OffCreditFor } from "@/components/ui/off-credit";
import { Card, cn, Segmented, Tag } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { SwipeRow } from "@/components/ui/swipe-row";
import { setScans, useScanState } from "@/lib/native/scans";
import { entryTotals, fmt } from "@/lib/nutrition/calc";
import { haptic } from "@/lib/client/api";
import { formatTime } from "@/lib/dates";
import { MEAL_TYPES, type FoodEntry, type MealType } from "@/lib/nutrition/types";

const MEAL_LABEL: Record<MealType, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
export { MEAL_LABEL };

export function FoodFeed({ entries, timeZone, date, today }: { entries: FoodEntry[]; timeZone: string; date: string; today: string }) {
  const [menu, setMenu] = useState<FoodEntry | null>(null);
  const actions = useEntryActions();
  const { fresh } = useScanState();
  const sorted = [...entries].sort((a, b) => b.logged_at.localeCompare(a.logged_at));

  return (
    <div className="space-y-2.5">
      {sorted.map((e) => {
        const t = entryTotals(e);
        return (
          <SwipeRow key={e.id} actionLabel="Delete" onAction={() => void actions.remove(e)} className="fade-up rounded-[var(--radius-card)] shadow-[var(--shadow)]" surface="">
          <Card className="p-2.5 pr-1 shadow-none">
            <div className="flex items-center gap-3">
            <Link href={mealHref(e.id)} className="flex min-w-0 flex-1 items-center gap-3" data-testid="feed-entry">
              <MealThumb url={e.photo_url} size={64} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[15px] font-semibold">{e.name}</span>
                </div>
                <div className="text-xs text-fg-muted">
                  {formatTime(e.logged_at, timeZone)} · {MEAL_LABEL[e.meal_type]}
                  {e.serving_multiplier !== 1 && ` · ×${Math.round(e.serving_multiplier * 100) / 100}`}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] tabular">
                  <span className="font-semibold">{fmt("calories", t.calories)} cal</span>
                  <span className="text-protein">{fmt("protein_g", t.protein_g)}g P</span>
                  <span className="text-carbs">{fmt("carbs_g", t.carbs_g)}g C</span>
                  <span className="text-fat">{fmt("fat_g", t.fat_g)}g F</span>
                  {e.source === "ai" && <Tag className="px-1.5 py-0">est.</Tag>}
                </div>
              </div>
            </Link>
            <button onClick={() => setMenu(e)} className="flex h-11 w-11 items-center justify-center rounded-full text-fg-subtle hover:bg-muted" aria-label={`Actions for ${e.name}`}>
              <MoreHorizontal className="h-5 w-5" />
            </button>
            </div>
            {fresh[e.id] && <JustScanned entry={e} unsure={fresh[e.id].confidence === "low"} onPortion={(v) => void actions.update(e, { serving_multiplier: v })} />}
          </Card>
          </SwipeRow>
        );
      })}
      <OffCreditFor ingredients={entries.flatMap((e) => e.ingredients)} />

      <Sheet open={Boolean(menu)} onOpenChange={(o) => !o && setMenu(null)} title={menu?.name ?? ""}>
        {menu && (
          <div className="space-y-3">
            <Segmented
              size="sm"
              value={menu.meal_type}
              onChange={async (v) => {
                const updated = await actions.update(menu, { meal_type: v });
                if (updated) setMenu(updated);
              }}
              options={MEAL_TYPES.map((m) => ({ value: m, label: MEAL_LABEL[m] }))}
            />
            <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
              <MenuItem href={mealHref(menu.id)} icon={<Pencil className="h-5 w-5" />} label="View & edit" />
              <MenuItem
                icon={<Copy className="h-5 w-5" />}
                label={date === today ? "Log again today" : "Log again on this day"}
                onClick={async () => {
                  await actions.duplicate(menu, date);
                  setMenu(null);
                }}
              />
              <MenuItem
                icon={<Star className="h-5 w-5" />}
                label="Save to favorites"
                onClick={async () => {
                  await actions.favorite(menu);
                  setMenu(null);
                }}
              />
              <MenuItem
                icon={<Trash2 className="h-5 w-5" />}
                label="Delete"
                danger
                onClick={async () => {
                  const m = menu;
                  setMenu(null);
                  await actions.remove(m);
                }}
              />
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function MenuItem({ icon, label, onClick, href, danger }: { icon: React.ReactNode; label: string; onClick?: () => void; href?: string; danger?: boolean }) {
  const cls = cn("flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] font-medium transition hover:bg-muted", danger && "text-danger");
  if (href)
    return (
      <Link href={href} className={cls}>
        {icon}
        {label}
      </Link>
    );
  return (
    <button onClick={onClick} className={cls}>
      {icon}
      {label}
    </button>
  );
}

/** Right after a scan: put the portion right with one tap, or open the details. */
function JustScanned({ entry, unsure, onPortion }: { entry: FoodEntry; unsure: boolean; onPortion: (v: number) => void }) {
  const hide = () => setScans((s) => ({ fresh: Object.fromEntries(Object.entries(s.fresh).filter(([id]) => id !== entry.id)) }));
  return (
    <div className="mr-1.5 mt-2.5 border-t border-line pt-2" data-testid="just-scanned">
      {unsure && <p className="mb-1 px-1 text-[13px] text-warning">We&apos;re less sure about this one. Take a quick look.</p>}
      <div className="flex items-center gap-1.5">
        <div className="flex flex-1 rounded-2xl bg-muted p-1" role="group" aria-label="Portion eaten">
          {([[0.5, "½"], [1, "1"], [1.5, "1½"], [2, "2"]] as const).map(([v, label]) => (
            <button key={v} onClick={() => (haptic("select"), onPortion(v))} aria-pressed={entry.serving_multiplier === v} aria-label={`${v} of the portion`} className={cn("h-9 flex-1 rounded-xl text-sm font-semibold tabular text-fg-muted", entry.serving_multiplier === v && "bg-card text-fg shadow-sm")}>
              {label}
            </button>
          ))}
        </div>
        <Link href={mealHref(entry.id)} className={cn("flex h-11 items-center rounded-2xl px-4 text-sm font-semibold", unsure ? "bg-primary text-white" : "bg-muted")}>
          Edit
        </Link>
        <button onClick={hide} className="flex h-11 items-center rounded-2xl px-2 text-sm font-semibold text-primary dark:text-primary-bright">
          Done
        </button>
      </div>
    </div>
  );
}

export function EmptyFeed({ onLog }: { onLog: () => void }) {
  return (
    <Card className="overflow-hidden">
      <div className="relative h-36 w-full">
        <Image src="/brand/photos/scan-bowl.jpg" alt="" fill sizes="(max-width: 640px) 100vw, 576px" className="object-cover object-[50%_55%]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,transparent_40%,rgb(10_27_77/0.55))]" />
        <span className="font-display absolute bottom-3 left-4 text-lg font-bold text-white">Point. Snap. Eat.</span>
      </div>
      <div className="flex flex-col items-center px-6 pb-6 pt-4 text-center">
        <h3 className="font-display text-lg font-bold">Nothing logged yet</h3>
        <p className="mt-1 max-w-xs text-sm text-fg-muted">Point your camera at your plate, describe it, or pick a favorite. It takes seconds.</p>
        <button onClick={onLog} className="mt-4 flex items-center gap-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_18px_-8px_rgb(0_102_245/0.6)] active:scale-95">
          <Utensils className="h-4 w-4" /> Log your first meal
        </button>
      </div>
    </Card>
  );
}
