/** Helpers for free-text AI replies (no server-only imports, so they're unit-testable). */

export const TRUNCATION_NOTE = "_(That reply ran long and was shortened. Ask me to continue for the rest.)_";

/**
 * Cut a reply that hit the output limit back to its last complete line or
 * sentence, so it never ends mid-word, and add a short note.
 */
export function trimTruncatedReply(text: string): string {
  const t = text.trimEnd();
  // The last place the reply was whole: the end of a line, or of a sentence.
  const line = t.lastIndexOf("\n");
  const sentence = [...t.matchAll(/[.!?)](?=\s)/g)].pop();
  const cut = Math.max(line, sentence?.index !== undefined ? sentence.index + 1 : -1);
  const kept = cut > 0 ? t.slice(0, cut).trimEnd() : t;
  return `${kept}\n\n${TRUNCATION_NOTE}`;
}
