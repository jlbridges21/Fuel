"use client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import type { FoodEntry, MealType } from "@/lib/nutrition/types";

/** Shared meal actions with undo where possible. */
export function useEntryActions() {
  const refresh = useRefreshNutrition();
  const qc = useQueryClient();

  const remove = async (entry: FoodEntry, onDeleted?: () => void) => {
    try {
      await api(`/api/entries/${entry.id}`, { method: "DELETE" });
      haptic("warning");
      refresh();
      onDeleted?.();
      toast(`Deleted “${entry.name}”`, {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              await api(`/api/entries/${entry.id}/restore`, { method: "POST" });
              refresh();
            } catch (e) {
              toast.error(errorMessage(e));
            }
          },
        },
      });
    } catch (e) {
      toast.error(errorMessage(e));
    }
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
