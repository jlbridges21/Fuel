/** Units helpers for reading workout screenshots. */

export const KM_PER_MI = 1.609344;

/**
 * Parse "1:23:45", "23:45", "45" (minutes) or "1h 20m" into seconds.
 * Returns null for anything unparseable or non-positive.
 */
export function parseDuration(input: string | null | undefined): number | null {
  if (!input) return null;
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const hm = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?$/);
  if (hm && (hm[1] || hm[2] || hm[3])) {
    const v = Number(hm[1] ?? 0) * 3600 + Number(hm[2] ?? 0) * 60 + Number(hm[3] ?? 0);
    return v > 0 ? v : null;
  }
  const parts = s.split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  let v: number;
  if (nums.length === 1) v = nums[0] * 60;
  else if (nums.length === 2) {
    if (nums[1] >= 60) return null;
    v = nums[0] * 60 + nums[1];
  } else {
    if (nums[1] >= 60 || nums[2] >= 60) return null;
    v = nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return v > 0 ? v : null;
}
