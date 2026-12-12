import data from "@/lib/nutrition/restaurants.json";

export interface RestaurantItem {
  name: string;
  serving: string;
  calories: number;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g?: number | null;
  sugar_g?: number | null;
  sat_fat_g?: number | null;
  sodium_mg?: number | null;
}
export interface Chain {
  id: string;
  name: string;
  source_url: string;
  source_note: string;
  items: RestaurantItem[];
}

export const RETRIEVED: string = (data as { retrieved: string }).retrieved;
export const CHAINS: Chain[] = ((data as { chains: Chain[] }).chains ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
export const getChain = (id: string) => CHAINS.find((c) => c.id === id) ?? null;
