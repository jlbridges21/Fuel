import type { PostgrestError } from "@supabase/supabase-js";

const PAGE = 1000;

/**
 * Every row of a query. The database API returns at most 1,000 rows per request
 * and says nothing when it leaves some out. The query must have a steady order.
 */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>): Promise<{ data: T[]; error: PostgrestError | null }> {
  const data: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const r = await page(from, from + PAGE - 1);
    if (r.error) return { data, error: r.error };
    data.push(...(r.data ?? []));
    if ((r.data?.length ?? 0) < PAGE) return { data, error: null };
  }
}

/** Long lists of ids or paths would overflow the request address. */
export const chunks = <T>(list: T[], size = 50): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
