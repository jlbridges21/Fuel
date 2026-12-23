import { z } from "zod";
import { check, handler, parseQuery, requireUser } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { addDaysIso, todayIn } from "@/lib/dates";
import { ENTRY_SELECT, hydrateEntries } from "@/lib/meals";
import { entryTotals } from "@/lib/nutrition/calc";
import { offBarcodes, offProductUrl } from "@/lib/nutrition/off";
import { dayStats, normalizeGoals } from "@/lib/progress";
import { allRows } from "@/lib/supabase/all-rows";

/** Credit for rows that contain Open Food Facts data. */
const dataCredit = (ings: Parameters<typeof offBarcodes>[0]) => {
  const codes = offBarcodes(ings);
  return codes.length ? `© Open Food Facts contributors (ODbL): ${codes.map(offProductUrl).join(" ")}` : null;
};

const TYPES = ["food_log", "ingredients", "daily_totals", "weight", "measurements", "water", "exercise", "targets"] as const;

/** CSV export of the user's own data. No AI involved. */
export const GET = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const today = todayIn(profile.timezone);
  const q = parseQuery(
    req.url,
    z.object({
      type: z.enum(TYPES),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  );
  const from = q.from ?? addDaysIso(today, -365);
  const to = q.to ?? today;
  let csv = "";

  if (q.type === "food_log" || q.type === "ingredients") {
    const rows = check(await allRows((a, b) => supabase.from("food_entries").select(ENTRY_SELECT).is("deleted_at", null).gte("local_date", from).lte("local_date", to).order("logged_at").order("id").range(a, b))) ?? [];
    const entries = await hydrateEntries(supabase, rows);
    if (q.type === "food_log") {
      csv = toCsv(
        ["date", "logged_at_utc", "time_zone", "meal_type", "name", "method", "source", "servings", "calories_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "saturated_fat_g", "sodium_mg", "cholesterol_mg", "notes", "data_credit"],
        entries.map((e) => {
          const t = entryTotals(e);
          return [e.local_date, e.logged_at, e.timezone, e.meal_type, e.name, e.method, e.source, e.serving_multiplier, t.calories, t.protein_g, t.carbs_g, t.fat_g, t.fiber_g, t.sugar_g, t.sat_fat_g, t.sodium_mg, t.cholesterol_mg, e.notes, dataCredit(e.ingredients)];
        }),
      );
    } else {
      csv = toCsv(
        ["date", "meal_name", "meal_servings", "ingredient", "quantity", "unit", "grams", "calories_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "saturated_fat_g", "sodium_mg", "cholesterol_mg", "source", "note", "data_credit"],
        entries.flatMap((e) =>
          e.ingredients.map((i) => [e.local_date, e.name, e.serving_multiplier, i.name, i.quantity, i.unit, i.grams, i.calories, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g, i.sugar_g, i.sat_fat_g, i.sodium_mg, i.cholesterol_mg, i.source, i.note, dataCredit([i])]),
        ),
      );
    }
  } else if (q.type === "daily_totals") {
    const goals = normalizeGoals(check(await supabase.from("nutrition_goals").select("*").order("effective_from")) ?? []);
    const days = await dayStats(supabase, from, to, goals);
    csv = toCsv(
      ["date", "logged", "entries", "calories_kcal", "protein_g", "carbs_g", "fat_g", "water_ml", "target_calories_kcal", "target_protein_g"],
      days.map((d) => [d.date, d.logged ? "yes" : "no", d.entries, d.calories, d.protein_g, d.carbs_g, d.fat_g, d.water_ml, d.target_calories, d.target_protein]),
    );
  } else if (q.type === "weight") {
    const rows = check(await allRows((a, b) => supabase.from("weight_entries").select("*").gte("local_date", from).lte("local_date", to).order("measured_at").order("id").range(a, b))) ?? [];
    csv = toCsv(["date", "measured_at_utc", "weight_kg", "weight_lb", "note"], rows.map((w: { local_date: string; measured_at: string; weight_kg: number; note: string | null }) => [w.local_date, w.measured_at, Number(w.weight_kg), Number(w.weight_kg) * 2.2046226218, w.note]));
  } else if (q.type === "measurements") {
    const rows = check(await allRows((a, b) => supabase.from("body_measurements").select("*").gte("measured_on", from).lte("measured_on", to).order("measured_on").order("id").range(a, b))) ?? [];
    csv = toCsv(["date", "measurement", "value_cm", "value_in", "note"], rows.map((m: { measured_on: string; kind: string; value_cm: number; note: string | null }) => [m.measured_on, m.kind, Number(m.value_cm), Number(m.value_cm) / 2.54, m.note]));
  } else if (q.type === "water") {
    const rows = check(await allRows((a, b) => supabase.from("water_entries").select("*").gte("local_date", from).lte("local_date", to).order("logged_at").order("id").range(a, b))) ?? [];
    csv = toCsv(["date", "logged_at_utc", "amount_ml", "amount_fl_oz"], rows.map((w: { local_date: string; logged_at: string; amount_ml: number }) => [w.local_date, w.logged_at, Number(w.amount_ml), Number(w.amount_ml) / 29.5735]));
  } else if (q.type === "exercise") {
    const rows = check(await allRows((a, b) => supabase.from("exercise_entries").select("*").gte("local_date", from).lte("local_date", to).order("logged_at").order("id").range(a, b))) ?? [];
    csv = toCsv(
      ["date", "logged_at_utc", "activity", "duration_min", "distance_km", "calories_kcal", "calories_source", "note"],
      rows.map((x: { local_date: string; logged_at: string; activity: string; duration_min: number | null; distance_km: number | null; calories: number | null; calories_source: string; note: string | null }) => [x.local_date, x.logged_at, x.activity, x.duration_min, x.distance_km, x.calories, x.calories_source, x.note]),
    );
  } else {
    const rows = check(await supabase.from("nutrition_goals").select("*").order("effective_from")) ?? [];
    csv = toCsv(
      ["effective_from", "calories_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "water_ml", "sugar_max_g", "sat_fat_max_g", "sodium_max_mg", "cholesterol_max_mg", "day_overrides_json", "source"],
      rows.map((g: Record<string, unknown>) => [g.effective_from, g.calories, g.protein_g, g.carbs_g, g.fat_g, g.fiber_g, g.water_ml, g.sugar_max_g, g.sat_fat_max_g, g.sodium_max_mg, g.cholesterol_max_mg, JSON.stringify(g.day_overrides ?? {}), g.source]),
    );
  }

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="point-and-eat-${q.type}-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
