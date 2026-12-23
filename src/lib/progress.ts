import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { check } from "./api";
import { dateRange } from "./dates";
import { targetsForDate, type GoalRow } from "./nutrition/goals";
import type { DayStat } from "./nutrition/trends";
import { allRows } from "./supabase/all-rows";

interface TotalRow {
  local_date: string;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
}

/** Deterministic per-day statistics over a bounded date range. */
export async function dayStats(supabase: SupabaseClient, start: string, end: string, goals: GoalRow[]): Promise<DayStat[]> {
  const [totals, water, status] = await Promise.all([
    allRows((a, b) => supabase.from("food_entry_totals").select("local_date, calories, protein_g, carbs_g, fat_g").gte("local_date", start).lte("local_date", end).order("local_date").order("entry_id").range(a, b)),
    allRows((a, b) => supabase.from("water_entries").select("local_date, amount_ml").gte("local_date", start).lte("local_date", end).order("local_date").order("id").range(a, b)),
    allRows((a, b) => supabase.from("daily_log_status").select("local_date, completed").gte("local_date", start).lte("local_date", end).order("local_date").range(a, b)),
  ]);
  const byDay = new Map<string, { n: number; cal: number | null; p: number | null; c: number | null; f: number | null }>();
  const add = (a: number | null, b: number | null) => (b === null || b === undefined ? a : (a ?? 0) + Number(b));
  for (const r of (check(totals) ?? []) as TotalRow[]) {
    const cur = byDay.get(r.local_date) ?? { n: 0, cal: null, p: null, c: null, f: null };
    cur.n++;
    cur.cal = add(cur.cal, r.calories);
    cur.p = add(cur.p, r.protein_g);
    cur.c = add(cur.c, r.carbs_g);
    cur.f = add(cur.f, r.fat_g);
    byDay.set(r.local_date, cur);
  }
  const waterBy = new Map<string, number>();
  for (const w of (check(water) ?? []) as Array<{ local_date: string; amount_ml: number }>) {
    waterBy.set(w.local_date, (waterBy.get(w.local_date) ?? 0) + Number(w.amount_ml));
  }
  const done = new Set(((check(status) ?? []) as Array<{ local_date: string; completed: boolean }>).filter((s) => s.completed).map((s) => s.local_date));

  return dateRange(start, end).map((date) => {
    const d = byDay.get(date);
    const t = targetsForDate(goals, date);
    return {
      date,
      logged: Boolean(d && d.n > 0),
      entries: d?.n ?? 0,
      calories: d?.cal ?? null,
      protein_g: d?.p ?? null,
      carbs_g: d?.c ?? null,
      fat_g: d?.f ?? null,
      water_ml: waterBy.get(date) ?? 0,
      target_calories: t?.calories ?? null,
      target_protein: t?.protein_g ?? null,
      completed: done.has(date),
    };
  });
}

export function normalizeGoals(rows: unknown[]): GoalRow[] {
  return (rows as GoalRow[]).map((g) => ({
    ...g,
    calories: Number(g.calories),
    protein_g: Number(g.protein_g),
    carbs_g: Number(g.carbs_g),
    fat_g: Number(g.fat_g),
    fiber_g: g.fiber_g === null ? null : Number(g.fiber_g),
    water_ml: g.water_ml === null ? null : Number(g.water_ml),
  }));
}
