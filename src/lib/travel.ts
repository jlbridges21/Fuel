/** "America/New_York" as people say it: "New York". */
export const zoneName = (tz: string) => tz.split("/").pop()!.replace(/_/g, " ");

function offsetNow(tz: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(at);
  return parts.find((p) => p.type === "timeZoneName")?.value;
}

/** Different clocks right now, not just different names: Chicago and Winnipeg are the same to someone logging lunch. */
export function clocksDiffer(a: string, b: string, at = new Date()) {
  try {
    return a !== b && offsetNow(a, at) !== offsetNow(b, at);
  } catch {
    return false;
  }
}
