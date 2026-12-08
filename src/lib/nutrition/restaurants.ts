/**
 * Restaurant mode: published nutrition for popular items at ~25 US chains,
 * bundled with the app (no AI, no network). Values come from each chain's own
 * published nutrition information; customizations change them.
 */
import data from "./restaurants.json";

export interface ChainItem {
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
  cholesterol_mg?: number | null;
}

export interface Chain {
  id: string;
  name: string;
  source_url: string;
  source_note?: string;
  items: ChainItem[];
}

export const RESTAURANT_DATA_RETRIEVED: string = (data as { retrieved?: string }).retrieved ?? "";

export const CHAINS: Chain[] = ((data as { chains: Chain[] }).chains ?? [])
  .filter((c) => c.items?.length)
  .sort((a, b) => a.name.localeCompare(b.name));

export const chainById = (id: string) => CHAINS.find((c) => c.id === id) ?? null;

export const itemSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Search chains and items: "big mac", "chick fil a nuggets", "chipotle chicken". */
export function searchRestaurants(query: string, limit = 30): Array<{ chain: Chain; item: ChainItem }> {
  const q = norm(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  const out: Array<{ chain: Chain; item: ChainItem; score: number }> = [];
  for (const chain of CHAINS) {
    const c = norm(chain.name);
    for (const item of chain.items) {
      const hay = `${c} ${norm(item.name)}`;
      if (!words.every((w) => hay.includes(w))) continue;
      const score = (norm(item.name).startsWith(q) ? 3 : 0) + (c.startsWith(words[0]) ? 1 : 0) - item.name.length / 100;
      out.push({ chain, item, score });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map(({ chain, item }) => ({ chain, item }));
}
