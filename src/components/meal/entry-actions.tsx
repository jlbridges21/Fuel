"use client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition, type DayResponse } from "@/lib/client/hooks";
import { deleteWithUndo } from "@/lib/client/undo";
import type { FoodEntry, MealType } from "@/lib/nutrition/types";

/** Shared meal actions with undo where possible. */
export function useEntryActions() {
  const refresh = useRefreshNutrition();
  const qc = useQueryClient();

  const remove = (entry: FoodEntry, onDeleted?: () => void) => {
    onDeleted?.();
    return deleteWithUndo({
      label: `Deleted “${entry.name}”`,
      hide: () => {
        const key = ["day", entry.local_date];
        const edit = (fn: (rows: FoodEntry[]) => FoodEntry[]) => {
          void qc.cancelQueries({ queryKey: key });
          qc.setQueryData<DayResponse>(key, (d) => (d ? { ...d, entries: fn(d.entries) } : d));
        };
        edit((rows) => rows.filter((r) => r.id !== entry.id));
        return () => edit((rows) => (rows.some((r) => r.id === entry.id) ? rows : [...rows, entry]));
      },
      remove: () => api(`/api/entries/${entry.id}`, { method: "DELETE" }),
      restore: () => api(`/api/entries/${entry.id}/restore`, { method: "POST" }),
      settled: refresh,
    });
  };

  const duplicate = async (entry: FoodEntry, localDate: string) => {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${entry.id}/duplicate`, { method: "POST", json: { client_request_id: newRequestId(), local_date: localDate } });
      haptic("success");
      refresh();
      toast.success("Meal logged again", {
        action: {
          label: "Undo",
          onClick: async () => {
            await api(`/api/entries/${res.entry.id}`, { method: "DELETE" }).catch(() => undefined);
            refresh();
          },
        },
      });
      return res.entry;
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const favorite = async (entry: FoodEntry) => {
    try {
      await api("/api/favorites", { method: "POST", json: { from_entry_id: entry.id } });
      qc.invalidateQueries({ queryKey: ["favorites"] });
      haptic("success");
      toast.success("Saved to favorites");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const update = async (entry: FoodEntry, patch: { meal_type?: MealType; local_date?: string; time?: string; name?: string; notes?: string | null; serving_multiplier?: number }) => {
    try {
      const res = await api<{ entry: FoodEntry }>(`/api/entries/${entry.id}`, { method: "PATCH", json: { version: entry.version, ...patch } });
      qc.setQueryData(["entry", entry.id], res);
      refresh();
      return res.entry;
    } catch (e) {
      toast.error(errorMessage(e));
      qc.invalidateQueries({ queryKey: ["entry", entry.id] });
    }
  };

  return { remove, duplicate, favorite, update };
}
