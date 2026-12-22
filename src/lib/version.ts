/** Compares "1.2.0"-style versions: negative when a is older than b. Missing parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export type UpdateState = "ok" | "recommended" | "required";

/** Anything missing or unreadable means "ok": a bad check must never lock anyone out. */
export function updateState(current: string, rules: { minVersion?: unknown; recommendedVersion?: unknown } | null | undefined): UpdateState {
  const valid = (v: unknown): v is string => typeof v === "string" && /^\d+(\.\d+){0,2}$/.test(v);
  if (!valid(current) || !rules) return "ok";
  if (valid(rules.minVersion) && compareVersions(current, rules.minVersion) < 0) return "required";
  if (valid(rules.recommendedVersion) && compareVersions(current, rules.recommendedVersion) < 0) return "recommended";
  return "ok";
}
