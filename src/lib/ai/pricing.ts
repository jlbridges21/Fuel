export interface PriceRow {
  id?: number;
  provider: string;
  model: string;
  input_per_mtok: number;
  output_per_mtok: number;
  cached_input_per_mtok: number;
  audio_per_minute: number;
  effective_from: string;
}

export interface UsageUnits {
  inputTokens?: number | null;
  outputTokens?: number | null;
  cachedInputTokens?: number | null;
  audioSeconds?: number | null;
}

/**
 * Estimated cost in USD at full precision (no per-request rounding).
 * `inputTokens` is the uncached input; cached reads are priced separately.
 */
export function computeCost(price: PriceRow, u: UsageUnits): number {
  const M = 1_000_000;
  const input = ((u.inputTokens ?? 0) * Number(price.input_per_mtok)) / M;
  const output = ((u.outputTokens ?? 0) * Number(price.output_per_mtok)) / M;
  const cached = ((u.cachedInputTokens ?? 0) * Number(price.cached_input_per_mtok)) / M;
  const audio = ((u.audioSeconds ?? 0) / 60) * Number(price.audio_per_minute);
  return input + output + cached + audio;
}

/** Pick the price row in effect at `at` (latest effective_from ≤ date). */
export function priceFor(rows: PriceRow[], provider: string, model: string, at: Date = new Date()): PriceRow | null {
  const day = at.toISOString().slice(0, 10);
  const candidates = rows
    .filter((r) => r.provider === provider && r.model === model && r.effective_from <= day)
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  return candidates[0] ?? null;
}

/** Rough pre-call estimate used for budget reservations (overestimates slightly). */
export function estimateCost(
  price: PriceRow | null,
  args: { promptChars: number; images: number; maxOutputTokens: number; audioSeconds?: number },
): number {
  if (!price) return 0.01; // unknown model → reserve a cent
  const inputTokens = Math.ceil(args.promptChars / 3.5) + args.images * 1600;
  return computeCost(price, {
    inputTokens,
    outputTokens: Math.min(args.maxOutputTokens, 2500),
    audioSeconds: args.audioSeconds,
  });
}

export function projectMonthEnd(spentSoFar: number, now: Date = new Date()): { projected: number | null; reliable: boolean } {
  const day = now.getUTCDate() - 1 + now.getUTCHours() / 24;
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  if (day < 1) return { projected: null, reliable: false };
  return { projected: (spentSoFar / day) * daysInMonth, reliable: day >= 5 };
}
