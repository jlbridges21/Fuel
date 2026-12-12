import "server-only";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { COMPANY, LEGAL } from "./config";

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
  const { body: main, faq } = splitFaq(body);
  const words = body.split(/\s+/).length;
  return {
    slug: file.replace(/\.md$/, ""),
    title: meta.title ?? file,
    description: meta.description ?? "",
    date: meta.date ?? "2026-12-11",
    category: meta.category ?? "Basics",
    image: `/brand/photos/blog/${meta.image ?? "counting-basics"}.jpg`,
    imageAlt: meta.imageAlt ?? "",
    keywords: (meta.keywords ?? "").split(",").map((k) => k.trim()).filter(Boolean),
    body: main,
    faq,
    readMinutes: Math.max(3, Math.round(words / 230)),
  };
}

export function getPosts(): BlogPost[] {
  let files: string[] = [];
  try {
    files = readdirSync(BLOG_DIR).filter((f) => f.endsWith(".md"));
  } catch {
    return [];
  }
  return files.map(loadPost).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
}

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
