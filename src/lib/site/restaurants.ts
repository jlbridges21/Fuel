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
  cholesterol_mg?: number | null;
}
export interface Chain {
  id: string;
  name: string;
  source_url: string;
  source_note: string;
  items: RestaurantItem[];
}

/** An item with its page slug and chain, for item pages, rankings and cross-links. */
export interface ChainItemRef {
  chain: Chain;
  item: RestaurantItem;
  slug: string;
  href: string;
}

export const RETRIEVED: string = (data as { retrieved: string }).retrieved;
export const CHAINS: Chain[] = ((data as { chains: Chain[] }).chains ?? []).filter((c) => c.items?.length).slice().sort((a, b) => a.name.localeCompare(b.name));
export const getChain = (id: string) => CHAINS.find((c) => c.id === id) ?? null;

const baseSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70)
    .replace(/-$/, "");

/** Every item of a chain with a unique slug (a repeated name gets -2, -3...). */
export function chainItems(chain: Chain): ChainItemRef[] {
  const seen = new Map<string, number>();
  return chain.items.map((item) => {
    const b = baseSlug(item.name) || "item";
    const n = (seen.get(b) ?? 0) + 1;
    seen.set(b, n);
    const slug = n === 1 ? b : `${b}-${n}`;
    return { chain, item, slug, href: `/restaurants/${chain.id}/${slug}` };
  });
}

let all: ChainItemRef[] | null = null;
export function allItems(): ChainItemRef[] {
  all ??= CHAINS.flatMap(chainItems);
  return all;
}

export const getItem = (chainId: string, slug: string) => allItems().find((r) => r.chain.id === chainId && r.slug === slug) ?? null;

/** Protein grams per 100 calories: the simplest "how filling for the calories" number. */
export const proteinPer100 = (i: RestaurantItem) => (i.calories > 0 && i.protein_g ? (i.protein_g / i.calories) * 100 : 0);

/** Drinks, sauces and condiments are left out of "meal" rankings. */
const NOT_A_MEAL = /\b(sauce|dressing|ketchup|mustard|mayo|syrup|creamer|coffee|latte|tea|lemonade|soda|coke|sprite|shake|smoothie|frappuccino|refresher|cold brew|macchiato|cappuccino|mocha|americano|espresso|water|juice|dip|ranch|salsa|guacamole|butter|jelly|cheese sauce|queso|gravy)\b/i;
export const isMeal = (i: RestaurantItem) => i.calories >= 250 && !NOT_A_MEAL.test(i.name);

/** Best protein per calorie among real meals with a meaningful amount of protein. */
export function highProteinItems(n = 60): ChainItemRef[] {
  return allItems()
    .filter((r) => isMeal(r.item) && (r.item.protein_g ?? 0) >= 25)
    .sort((a, b) => proteinPer100(b.item) - proteinPer100(a.item))
    .slice(0, n);
}

/** Lighter meals: under 500 calories, at least 15 g protein, ranked by protein per calorie. */
export function lowCalorieItems(n = 60): ChainItemRef[] {
  return allItems()
    .filter((r) => isMeal(r.item) && r.item.calories <= 500 && (r.item.protein_g ?? 0) >= 15)
    .sort((a, b) => proteinPer100(b.item) - proteinPer100(a.item))
    .slice(0, n);
}
