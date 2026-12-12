"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import type { SearchIndex } from "@/lib/site/content";

/**
 * Full-text search across every blog post. The index (built at deploy time)
 * loads the first time someone focuses the box. Results are ranked by post,
 * and each shows the passages where the answer appears, linked to that spot.
 */

const STOP = new Set(
  "a an and are as at be before after by can do does for from how i if in into is it me my of on or should the to vs versus what when where which who why will with you your much many good best bad".split(" "),
);
// Words that don't have to match, but tell two close articles apart ("before" vs "after", "good" vs "bad").
const OPPOSITES: Array<[string, string]> = [["before", "after"], ["after", "before"], ["good", "bad"], ["bad", "good"], ["morning", "night"], ["night", "morning"]];
const STEER = new Set(["before", "after", "night", "morning", "best", "good", "bad", "too", "much", "many", "vs"]);

const SYNONYMS: Record<string, string[]> = {
  carb: ["carbohydrate"],
  carbohydrate: ["carb"],
  fat: ["fats"],
  workout: ["training", "exercise", "lift"],
  exercise: ["workout", "training"],
  run: ["running", "runner"],
  stretch: ["stretching"],
  sore: ["soreness", "doms"],
  doms: ["sore", "soreness"],
  calorie: ["kcal"],
  night: ["bed", "bedtime", "evening"],
  bed: ["night", "bedtime"],
  weight: ["weigh"],
  lose: ["loss", "losing"],
  belly: ["abdominal", "waist"],
  sugar: ["sweet"],
  water: ["hydration", "fluid"],
  hydration: ["water", "fluid"],
};

/** A light stemmer: enough to match run/running/runs, stretch/stretching, carbs/carb. */
function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 4 && /(ches|shes|xes|zes|sses)$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) w = w.slice(0, -1);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith("nn")) w = w.slice(0, -1); // runn -> run
  if (w.length > 4 && w.endsWith("ie")) w = w.slice(0, -2) + "y"; // calorie -> calory, like calories
  return w;
}
const words = (s: string): string[] => s.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) ?? [];

interface Term {
  word: string;
  /** Stems that count as a match. */
  stems: string[];
}
function parseQuery(q: string): Term[] {
  const out: Term[] = [];
  for (const w of words(q)) {
    if (STOP.has(w) || w.length < 2) continue;
    const st = stem(w);
    const alts = new Set([st, ...(SYNONYMS[st] ?? []).map(stem), ...(SYNONYMS[w] ?? []).map(stem)]);
    out.push({ word: w, stems: [...alts] });
  }
  return out;
}

interface Hit {
  slug: string;
  title: string;
  category: string;
  score: number;
  passages: Array<{ heading: string; anchor: string; text: string; score: number }>;
}

export function search(index: SearchIndex, q: string): Hit[] {
  const terms = parseQuery(q);
  if (!terms.length) return [];
  const phrase = q.toLowerCase().trim();
  const qWords = words(q);
  const stemCount = (text: string, stems: string[]) => {
    let n = 0;
    for (const w of words(text)) if (stems.includes(stem(w))) n++;
    return n;
  };
  const posts = new Map(index.posts.map((p) => [p.s, p]));
  const byPost = new Map<string, Hit>();
  for (const sec of index.sections) {
    const p = posts.get(sec.s)!;
    let score = 0;
    let matched = 0;
    for (const t of terms) {
      const inTitle = stemCount(p.t, t.stems);
      const inHead = stemCount(sec.h, t.stems);
      const inText = stemCount(sec.x, t.stems);
      const inKeys = stemCount(p.k, t.stems);
      if (inTitle + inHead + inText + inKeys > 0) matched++;
      score += inTitle * 4 + inKeys * 2 + inHead * 5 + Math.min(inText, 6);
    }
    if (!matched) continue;
    // Steering words ("before", "night"...) don't decide a match but nudge which passage wins.
    for (const w of qWords) {
      if (!STEER.has(w)) continue;
      score += stemCount(sec.h, [w]) * 4 + Math.min(stemCount(sec.x, [w]), 3);
      const opp = OPPOSITES.find(([a]) => a === w)?.[1];
      if (opp && !qWords.includes(opp) && stemCount(sec.h, [opp])) score -= 6;
    }
    // Passages must contain most of the query; a one-word match in a long query is noise.
    const coverage = matched / terms.length;
    if (terms.length > 1 && coverage < 0.6) continue;
    score *= coverage * coverage;
    if (phrase.length > 6 && (sec.h.toLowerCase().includes(phrase) || sec.x.toLowerCase().includes(phrase))) score += 12;
    if (phrase.length > 6 && p.t.toLowerCase().includes(phrase)) score += 20;
    let hit = byPost.get(sec.s);
    if (!hit) {
      hit = { slug: sec.s, title: p.t, category: p.c, score: 0, passages: [] };
      byPost.set(sec.s, hit);
    }
    hit.passages.push({ heading: sec.h, anchor: sec.a, text: sec.x, score });
  }
  const hits = [...byPost.values()];
  for (const h of hits) {
    h.passages.sort((a, b) => b.score - a.score);
    // Best passage counts most; more matching passages add a little.
    h.score = h.passages[0].score + h.passages.slice(1, 4).reduce((s, x) => s + x.score * 0.25, 0);
    h.passages = h.passages.slice(0, 2);
    // A title that covers every term, plus the steering words, is almost certainly the article asked for.
    const titleStems = new Set(words(h.title).map(stem));
    const titleAll = terms.every((t) => t.stems.some((x) => titleStems.has(x)));
    if (titleAll) h.score += 35;
    const asked = new Set(words(q));
    for (const w of asked) if (STEER.has(w) && titleStems.has(stem(w))) h.score += titleAll ? 12 : 4;
    // ...and a title about the opposite case ("after" when you asked "before") drops a little.
    for (const [a, b] of OPPOSITES) if (asked.has(a) && !asked.has(b) && titleStems.has(b)) h.score -= 10;
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** A ~200-character window around the first matching word, with matches marked. */
function Snippet({ text, terms }: { text: string; terms: Term[] }) {
  const stems = terms.flatMap((t) => t.stems);
  const tokens = text.split(/(\s+)/);
  let first = tokens.findIndex((tk) => stems.includes(stem(words(tk)[0] ?? "")));
  if (first < 0) first = 0;
  let start = first;
  let len = 0;
  while (start > 0 && len < 70) len += tokens[--start].length;
  const out: ReactNode[] = [];
  let chars = 0;
  for (let i = start; i < tokens.length && chars < 220; i++) {
    const tk = tokens[i];
    chars += tk.length;
    const w = words(tk)[0];
    out.push(
      w && stems.includes(stem(w)) ? (
        <mark key={i} className="rounded bg-[#fff1b8] px-0.5 text-[#0a1b4d]">
          {tk}
        </mark>
      ) : (
        tk
      ),
    );
  }
  return (
    <>
      {start > 0 && "… "}
      {out}
      {chars >= 220 && " …"}
    </>
  );
}

const EXAMPLES = ["protein before or after workout", "stretching before running", "how much fat for runners", "protein at night", "carbs per day"];

export function BlogSearch({ initialQuery = "", full = false, className }: { initialQuery?: string; full?: boolean; className?: string }) {
  const [q, setQ] = useState(initialQuery);
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(full ? 20 : 6);
  const loading = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const load = () => {
    if (index || loading.current) return;
    loading.current = true;
    fetch("/blog/search-index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: SearchIndex) => setIndex(d))
      .catch(() => setFailed(true));
  };

  // The full search page reads ?q= on arrival (the page itself is static).
  useEffect(() => {
    if (!full) return;
    const fromUrl = new URLSearchParams(window.location.search).get("q");
    if (fromUrl) {
      setQ(fromUrl); // eslint-disable-line react-hooks/set-state-in-effect -- one-time sync from the URL
    }
    load();
    input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full]);

  // Keep the search page's URL shareable.
  useEffect(() => {
    if (!full) return;
    const t = setTimeout(() => window.history.replaceState(null, "", q.trim() ? `?q=${encodeURIComponent(q.trim())}` : window.location.pathname), 300);
    return () => clearTimeout(t);
  }, [q, full]);

  const terms = useMemo(() => parseQuery(q), [q]);
  const hits = useMemo(() => (index && q.trim().length > 1 ? search(index, q) : []), [index, q]);
  const active = q.trim().length > 1;

  return (
    <div className={twMerge("mx-auto w-full max-w-3xl", className)}>
      <form
        role="search"
        action="/blog/search"
        onSubmit={(e) => {
          if (full) e.preventDefault();
        }}
        className="relative"
      >
        <label htmlFor={full ? "blog-search-full" : "blog-search"} className="sr-only">
          Search the blog
        </label>
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#8592ad]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          ref={input}
          id={full ? "blog-search-full" : "blog-search"}
          name="q"
          type="search"
          autoComplete="off"
          value={q}
          onFocus={load}
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(full ? 20 : 6);
            load();
          }}
          placeholder="Ask a question, like “protein before or after a workout?”"
          className="h-14 w-full rounded-2xl border border-[#d6e6fd] bg-white pl-14 pr-5 text-[16px] text-[#0a1b4d] shadow-[0_20px_40px_-30px_rgb(10_27_77/0.45)] outline-none placeholder:text-[#8592ad] focus:border-[#0066f5] focus:ring-4 focus:ring-[#0066f5]/10"
        />
      </form>

      {!active && (
        <p className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[14px] text-[#4a5878]">
          <span>Try:</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setQ(ex);
                load();
              }}
              className="rounded-full bg-[#eef4fe] px-3 py-1 font-medium text-[#0a1b4d] hover:bg-[#d6e6fd]"
            >
              {ex}
            </button>
          ))}
        </p>
      )}

      {active && (
        <div className="mt-4 text-left" aria-live="polite">
          {failed ? (
            <p className="rounded-2xl bg-[#f7f9fc] px-5 py-4 text-[15px] text-[#4a5878]">Search couldn&apos;t load. Browse the topics below instead.</p>
          ) : !index ? (
            <p className="px-1 text-[15px] text-[#4a5878]">Searching…</p>
          ) : hits.length === 0 ? (
            <p className="rounded-2xl bg-[#f7f9fc] px-5 py-4 text-[15px] text-[#4a5878]">
              No guides mention that yet. Try fewer or simpler words, or browse the topics below.
            </p>
          ) : (
            <>
              <p className="px-1 text-[14px] text-[#4a5878]">
                {hits.length} {hits.length === 1 ? "guide mentions" : "guides mention"} this
              </p>
              <ol className="mt-3 space-y-3">
                {hits.slice(0, limit).map((h) => (
                  <li key={h.slug} className="rounded-[20px] border border-[#e2e8f2] bg-white p-5">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{h.category}</p>
                    <Link href={`/blog/${h.slug}`} className="mt-1 block text-[18px] font-bold leading-snug text-[#0a1b4d] hover:text-[#0066f5]">
                      {h.title}
                    </Link>
                    <ul className="mt-3 space-y-3">
                      {h.passages.map((p, i) => (
                        <li key={i}>
                          <Link href={`/blog/${h.slug}${p.anchor ? `#${p.anchor}` : ""}`} className="group block rounded-xl border-l-2 border-[#d6e6fd] pl-4 hover:border-[#0066f5]">
                            {p.heading && <span className="block text-[14px] font-semibold text-[#0a1b4d] group-hover:text-[#0066f5]">{p.anchor === "faq" ? `FAQ: ${p.heading}` : p.heading}</span>}
                            <span className="mt-0.5 block text-[14px] leading-relaxed text-[#4a5878]">
                              <Snippet text={p.text} terms={terms} />
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
              {hits.length > limit && (
                <div className="mt-4 text-center">
                  {full ? (
                    <button type="button" onClick={() => setLimit(limit + 20)} className="rounded-2xl px-5 py-3 text-[15px] font-semibold text-[#0066f5] ring-1 ring-[#d6e6fd] hover:bg-[#eef4fe]">
                      Show more results
                    </button>
                  ) : (
                    <Link href={`/blog/search?q=${encodeURIComponent(q.trim())}`} className="rounded-2xl px-5 py-3 text-[15px] font-semibold text-[#0066f5] ring-1 ring-[#d6e6fd] hover:bg-[#eef4fe]">
                      See all {hits.length} results →
                    </Link>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
