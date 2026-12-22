/** Shown wherever a person has used up their monthly AI allowance. Shared by the server and the app. */
export function aiLimitMessage(resetsAt: string | Date): string {
  const day = new Date(resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  return `You've reached this month's AI limit. It resets on ${day} (UTC). Search, barcode, favorites and manual logging still work.`;
}
