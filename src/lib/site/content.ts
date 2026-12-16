import "server-only";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { autolink, chainAnchors } from "./autolink";
import { COMPANY, LEGAL } from "./config";
import { CHAINS } from "./restaurants";

const BLOG_DIR = path.join(process.cwd(), "src/content/blog");
const LEGAL_DIR = path.join(process.cwd(), "src/content/legal");

export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  date: string;
  category: string;
  image: string;
  imageAlt: string;
  keywords: string[];
  body: string;
  faq: Array<{ q: string; a: string }>;
  readMinutes: number;
  /** H2 headings, for the table of contents. */
  toc: Array<{ id: string; text: string }>;
}

/** Blog categories, in the order the blog shows them. Old category names map onto these. */
export const CATEGORIES = [
  { slug: "weight-loss", name: "Weight loss", blurb: "Calorie deficits, plateaus, hunger and keeping weight off, explained without the fads." },
  { slug: "muscle-and-strength", name: "Muscle & strength", blurb: "Bulking, cutting, recomposition and eating to build muscle." },
  { slug: "running-and-endurance", name: "Running & endurance", blurb: "Fueling runs, races and recovery, from 5K to marathon." },
  { slug: "recovery-and-mobility", name: "Recovery & mobility", blurb: "Stretching, soreness, sleep and staying healthy enough to keep training." },
  { slug: "protein", name: "Protein", blurb: "How much you need, where to get it and how to hit your number." },
  { slug: "nutrition-basics", name: "Nutrition basics", blurb: "Calories, macros, TDEE and labels, in plain language." },
  { slug: "eating-out", name: "Eating out", blurb: "Restaurants, fast food and takeout without losing track." },
  { slug: "meal-planning", name: "Meal planning", blurb: "Meal prep, home cooking and eating well on a budget." },
  { slug: "food-guides", name: "Food guides", blurb: "Calories and protein in the foods and drinks you have every day." },
  { slug: "healthy-habits", name: "Healthy habits", blurb: "Consistency, tracking habits and routines that stick." },
] as const;

const CATEGORY_ALIASES: Record<string, string> = {
  Basics: "Nutrition basics",
  Macros: "Nutrition basics",
  Labels: "Nutrition basics",
  "Meal prep": "Meal planning",
  Snacks: "Food guides",
  Workouts: "Muscle & strength",
};

export const categorySlug = (name: string) => CATEGORIES.find((c) => c.name === name)?.slug ?? "nutrition-basics";
export const getCategory = (slug: string) => CATEGORIES.find((c) => c.slug === slug) ?? null;

/** Heading text to an anchor id; must match the ids the Markdown component gives h2s. */
export function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_[\]()]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const PHOTOS_DIR = path.join(process.cwd(), "public/brand/photos");
/** `image:` may be "protein" (a blog photo), "blog/protein", "site/sushi", "breakfast", "library/pasta" or "people/runner". */
function imagePath(key: string): string {
  const k = key.replace(/\.(jpg|webp)$/, "");
  if (k.startsWith("people/") && existsSync(path.join(process.cwd(), "public/brand", `${k}.webp`))) return `/brand/${k}.webp`;
  if (existsSync(path.join(PHOTOS_DIR, `${k}.webp`))) return `/brand/photos/${k}.webp`;
  if (!k.includes("/") && existsSync(path.join(PHOTOS_DIR, "blog", `${k}.jpg`))) return `/brand/photos/blog/${k}.jpg`;
  if (existsSync(path.join(PHOTOS_DIR, `${k}.jpg`))) return `/brand/photos/${k}.jpg`;
  return "/brand/photos/blog/counting-basics.jpg";
}

/** Splits `---` frontmatter (`key: value` lines; the value is everything after the first colon). */
function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, body: raw };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return { meta, body: raw.slice(m[0].length) };
}

/** Pulls the trailing `## FAQ` section out as question/answer pairs for FAQ schema. */
function splitFaq(body: string): { body: string; faq: Array<{ q: string; a: string }> } {
  const idx = body.search(/^## FAQ\s*$/m);
  if (idx < 0) return { body, faq: [] };
  const faqText = body.slice(idx).replace(/^## FAQ\s*$/m, "");
  const faq = faqText
    .split(/^### /m)
    .slice(1)
    .map((chunk) => {
      const [q, ...rest] = chunk.split("\n");
      return { q: q.trim(), a: rest.join("\n").trim() };
    })
    .filter((f) => f.q && f.a);
  return { body: body.slice(0, idx).trim(), faq };
}

function loadPost(file: string): BlogPost {
  const { meta, body } = parseFrontmatter(readFileSync(path.join(BLOG_DIR, file), "utf8"));
  const { body: raw, faq } = splitFaq(body);
  const slug = file.replace(/\.md$/, "");
  const main = raw;
  const words = body.split(/\s+/).length;
  return {
    slug,
    title: meta.title ?? file,
    description: meta.description ?? "",
    date: meta.date ?? "2026-12-11",
    category: CATEGORY_ALIASES[meta.category ?? ""] ?? meta.category ?? "Nutrition basics",
    image: imagePath(meta.image ?? "counting-basics"),
    imageAlt: meta.imageAlt ?? "",
    keywords: (meta.keywords ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    body: main,
    faq,
    readMinutes: Math.max(3, Math.round(words / 230)),
    toc: [...main.matchAll(/^## (.+)$/gm)].map((m) => ({ id: headingId(m[1]), text: m[1].replace(/[*`]/g, "").trim() })),
  };
}

let cache: BlogPost[] | null = null;
export function getPosts(): BlogPost[] {
  if (cache && process.env.NODE_ENV === "production") return cache;
  let files: string[] = [];
  try {
    files = readdirSync(BLOG_DIR).filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
  const loaded = files.map(loadPost);
  // Contextual internal links need every post's category, so they are added once all posts are loaded.
  const categoryOf = new Map(loaded.map((p) => [`/blog/${p.slug}`, p.category]));
  const chains = chainAnchors(CHAINS);
  for (const p of loaded) p.body = autolink(p.body, `/blog/${p.slug}`, chains, { category: p.category, categoryOf: (href) => categoryOf.get(href) });
  cache = loaded.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
  return cache;
}

export const getPostsInCategory = (name: string) => getPosts().filter((p) => p.category === name);

/** Posts by slug, in the order given, skipping any that don't exist. */
export const getPostsBySlug = (slugs: string[]) => slugs.map((s) => getPosts().find((p) => p.slug === s)).filter((p): p is BlogPost => !!p);

/** Same category first, then the most keyword overlap, then the newest. */
export function getRelated(post: BlogPost, n = 3): BlogPost[] {
  const kw = new Set(post.keywords.flatMap((k) => k.toLowerCase().split(/\s+/)).filter((w) => w.length > 3));
  // Posts this one links to are already in the reader's path; prefer others.
  const linked = new Set([...post.body.matchAll(/\]\(\/blog\/([a-z0-9-]+)\)/g)].map((m) => m[1]));
  const score = (p: BlogPost) =>
    (p.category === post.category ? 10 : 0) + p.keywords.flatMap((k) => k.toLowerCase().split(/\s+/)).filter((w) => kw.has(w)).length - (linked.has(p.slug) ? 3 : 0);
  return getPosts()
    .filter((p) => p.slug !== post.slug)
    .map((p) => ({ p, s: score(p) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.p);
}

/** Which posts link to which pages, for "articles that mention this" lists. */
export const postsLinkingTo = (href: string) => getPosts().filter((p) => p.body.includes(`](${href})`));

export function getPost(slug: string): BlogPost | null {
  return getPosts().find((p) => p.slug === slug) ?? null;
}

/**
 * A legal document from src/content/legal, with known placeholders filled from
 * config. Attorney notes ([ATTORNEY: …]) are removed; anything still in
 * [BRACKETS] is left for the page to highlight.
 */
export function getLegal(name: string): string {
  const raw = readFileSync(path.join(LEGAL_DIR, `${name}.md`), "utf8");
  const fill: Record<string, string> = {
    "[COMPANY]": COMPANY.legalName,
    "[ADDRESS]": COMPANY.address,
    "[PRIVACY EMAIL]": COMPANY.privacyEmail,
    "[SUPPORT EMAIL]": COMPANY.supportEmail,
    "[EFFECTIVE DATE]": LEGAL.effectiveDate,
    "[1.0]": LEGAL.version,
    "[AI VENDOR]": LEGAL.aiVendors,
    "[HOSTING]": LEGAL.hosting,
    "[SUBSCRIPTION TOOL]": LEGAL.subscriptionTool,
    "[ANALYTICS]": LEGAL.analytics,
    "[EMAIL AND SUPPORT TOOL]": LEGAL.emailTool,
    "[15 to 20]": LEGAL.dailyScanCap,
  };
  let text = raw
    .replace(/&#91;/g, "\\[")
    // Attorney notes, including ones with nested brackets or links, up to the closing "]" at line end or before a sentence.
    .replace(/\\?\[ATTORNEY[^\n]*?\\?\](?=\s*$|\s)/gm, "")
    .replace(/\\\[/g, "[")
    .replace(/\\\]/g, "]")
    .replace(/&#91;/g, "[");
  for (const [k, v] of Object.entries(fill)) text = text.split(k).join(v);
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}

/** The nutrition glossary: `### Term` entries in src/content/glossary.md. */
export function getGlossary(): Array<{ term: string; id: string; body: string }> {
  let raw = "";
  try {
    raw = readFileSync(path.join(process.cwd(), "src/content/glossary.md"), "utf8");
  } catch {
    return [];
  }
  return raw
    .split(/^### /m)
    .slice(1)
    .map((chunk) => {
      const [term, ...rest] = chunk.split("\n");
      return { term: term.trim(), id: headingId(term), body: rest.join("\n").trim() };
    })
    .filter((t) => t.term && t.body)
    .sort((a, b) => a.term.localeCompare(b.term));
}

/** One searchable passage: a post's intro, one of its H2 sections, or one FAQ answer. */
export interface SearchSection {
  /** Post slug */
  s: string;
  /** Section heading ("" for the intro) */
  h: string;
  /** Anchor on the post page ("" for the top) */
  a: string;
  /** Plain text */
  x: string;
}
export interface SearchIndex {
  posts: Array<{ s: string; t: string; c: string; d: string; k: string }>;
  sections: SearchSection[];
}

/** Markdown to plain text for search: drops link targets, emphasis, table pipes and heading marks. */
function plain(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, "")
    .replace(/\|/g, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Everything the blog search looks through, split by section so results can link to the exact spot. */
export function getSearchIndex(): SearchIndex {
  const posts = getPosts();
  const sections: SearchSection[] = [];
  for (const p of posts) {
    const parts = p.body.split(/^## /m);
    const intro = plain(parts[0]);
    if (intro) sections.push({ s: p.slug, h: "", a: "", x: intro });
    for (const part of parts.slice(1)) {
      const nl = part.indexOf("\n");
      const heading = (nl < 0 ? part : part.slice(0, nl)).trim();
      if (/^sources$/i.test(heading)) continue;
      const text = plain(nl < 0 ? "" : part.slice(nl));
      if (text) sections.push({ s: p.slug, h: heading.replace(/[*`]/g, ""), a: headingId(heading), x: text });
    }
    for (const f of p.faq) sections.push({ s: p.slug, h: f.q, a: "faq", x: plain(f.a) });
  }
  return {
    posts: posts.map((p) => ({ s: p.slug, t: p.title, c: p.category, d: p.description, k: p.keywords.join(", ") })),
    sections,
  };
}
