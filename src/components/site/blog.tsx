import Image from "next/image";
import Link from "next/link";
import { PlateRings } from "@/components/home/brand-header";
import { PRICING } from "@/lib/site/config";
import { CATEGORIES, categorySlug, type BlogPost } from "@/lib/site/content";
import { SCREEN } from "@/lib/site/app-media";
import { Phone } from "./phone";
import { GetAppButtons } from "./ui";

/* Blog building blocks: cards, category chips and in-article calls to action. */

export function PostCard({ post, priority, compact }: { post: BlogPost; priority?: boolean; compact?: boolean }) {
  return (
    <Link href={`/blog/${post.slug}`} className="group block">
      <div className="relative aspect-[16/10] overflow-hidden rounded-[24px] bg-[#eef4fe]">
        <Image src={post.image} alt={post.imageAlt} fill priority={priority} sizes="(max-width: 640px) 100vw, 380px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
      </div>
      <p className="mt-4 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{post.category}</p>
      <h3 className={`mt-1 font-bold leading-snug group-hover:text-[#0066f5] ${compact ? "text-lg" : "text-xl"}`}>{post.title}</h3>
      {!compact && <p className="mt-2 line-clamp-2 text-[15px] text-[#4a5878]">{post.description}</p>}
      <p className="mt-3 text-sm text-[#4a5878]">{post.readMinutes} min read</p>
    </Link>
  );
}

/** A compact text-only list, for dense link sections. */
export function PostList({ posts }: { posts: BlogPost[] }) {
  return (
    <ul className="divide-y divide-[#e2e8f2] rounded-[24px] border border-[#e2e8f2] bg-white">
      {posts.map((p) => (
        <li key={p.slug}>
          <Link href={`/blog/${p.slug}`} className="group flex items-center justify-between gap-4 px-5 py-4">
            <span>
              <span className="block text-[16px] font-semibold leading-snug text-[#0a1b4d] group-hover:text-[#0066f5]">{p.title}</span>
              <span className="mt-0.5 block text-[13px] text-[#4a5878]">
                {p.category} · {p.readMinutes} min read
              </span>
            </span>
            <span aria-hidden className="text-[#0066f5] transition group-hover:translate-x-0.5">
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function CategoryChips({ active, counts }: { active?: string; counts?: Record<string, number> }) {
  const chip = "rounded-full px-4 py-2 text-[14px] font-semibold transition";
  return (
    <nav aria-label="Blog topics" className="flex flex-wrap gap-2">
      <Link href="/blog" className={`${chip} ${!active ? "bg-[#0a1b4d] text-white" : "bg-[#eef4fe] text-[#0a1b4d] hover:bg-[#d6e6fd]"}`}>
        All
      </Link>
      {CATEGORIES.filter((c) => !counts || counts[c.name]).map((c) => (
        <Link key={c.slug} href={`/blog/category/${c.slug}`} className={`${chip} ${active === c.slug ? "bg-[#0a1b4d] text-white" : "bg-[#eef4fe] text-[#0a1b4d] hover:bg-[#d6e6fd]"}`}>
          {c.name}
          {counts?.[c.name] ? <span className="ml-1.5 opacity-60">{counts[c.name]}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Which goal page fits readers of each category. */
export const CATEGORY_GOAL: Record<string, { href: string; label: string }> = {
  "Weight loss": { href: "/for/weight-loss", label: "Point & Eat for weight loss" },
  "Muscle & strength": { href: "/for/muscle-gain", label: "Point & Eat for building muscle" },
  "Running & endurance": { href: "/for/runners", label: "Point & Eat for runners" },
  "Recovery & mobility": { href: "/for/runners", label: "Point & Eat for runners" },
  Protein: { href: "/for/high-protein", label: "Point & Eat for high-protein eating" },
  "Nutrition basics": { href: "/for/beginners", label: "Point & Eat for beginners" },
  "Eating out": { href: "/for/busy-people", label: "Point & Eat for busy people" },
  "Meal planning": { href: "/for/busy-people", label: "Point & Eat for busy people" },
  "Food guides": { href: "/for/healthy-eating", label: "Point & Eat for eating healthier" },
  "Healthy habits": { href: "/for/beginners", label: "Point & Eat for beginners" },
};

/** Pages to visit next from an article, by category: a goal page, a free tool and a feature. */
const T = {
  calories: { href: "/calorie-calculator", label: "Calorie calculator", kind: "Free tool" },
  tdee: { href: "/tools/tdee-calculator", label: "TDEE calculator", kind: "Free tool" },
  protein: { href: "/tools/protein-calculator", label: "Protein calculator", kind: "Free tool" },
  deficit: { href: "/tools/calorie-deficit-calculator", label: "Calorie deficit calculator", kind: "Free tool" },
  restaurants: { href: "/restaurants", label: "Restaurant calories, 50+ chains", kind: "Free tool" },
  glossary: { href: "/glossary", label: "Nutrition glossary", kind: "Reference" },
};
const F = {
  photo: { href: "/features/photo-scan", label: "Photo scan", kind: "Feature" },
  label: { href: "/features/label-scan", label: "Label & barcode scan", kind: "Feature" },
  voice: { href: "/features/voice", label: "Voice & text logging", kind: "Feature" },
  restaurants: { href: "/features/restaurants", label: "Restaurant nutrition", kind: "Feature" },
  goals: { href: "/features/goals", label: "Personal targets", kind: "Feature" },
  progress: { href: "/features/progress", label: "Progress & coach", kind: "Feature" },
};
const G = (href: string, label: string) => ({ href, label, kind: "Goal" });
export const CATEGORY_LINKS: Record<string, Array<{ href: string; label: string; kind: string }>> = {
  "Weight loss": [G("/for/weight-loss", "Lose weight with Point & Eat"), T.deficit, F.progress, G("/for/cutting", "Cutting: lose fat, keep muscle")],
  "Muscle & strength": [G("/for/muscle-gain", "Build muscle with Point & Eat"), T.protein, F.goals, G("/for/bulking", "Bulk with a lean surplus")],
  "Running & endurance": [G("/for/runners", "Point & Eat for runners"), T.tdee, F.photo, G("/for/high-protein", "Eat more protein")],
  "Recovery & mobility": [G("/for/runners", "Point & Eat for runners"), T.protein, F.progress, G("/for/muscle-gain", "Build muscle")],
  Protein: [G("/for/high-protein", "Hit your protein number"), T.protein, F.label, G("/for/muscle-gain", "Build muscle")],
  "Nutrition basics": [G("/for/beginners", "Start tracking, no math"), T.tdee, T.glossary, F.goals],
  "Eating out": [G("/for/busy-people", "Logging for busy schedules"), T.restaurants, F.restaurants, F.photo],
  "Meal planning": [G("/for/busy-people", "Logging for busy schedules"), T.calories, F.voice, G("/for/healthy-eating", "Eat healthier")],
  "Food guides": [G("/for/healthy-eating", "Know what's on your plate"), T.calories, F.label, F.photo],
  "Healthy habits": [G("/for/beginners", "Start tracking, no math"), T.calories, F.voice, G("/for/maintenance", "Maintain your weight")],
};

/** A row of next steps after an article: goal page, tool and feature for its topic. */
export function TopicLinks({ category }: { category: string }) {
  const base = CATEGORY_LINKS[category];
  if (!base) return null;
  // Every article also points at the calorie calculator, and food topics at the restaurant rankings.
  const extra = [
    ...(base.some((l) => l.href === T.calories.href) ? [] : [T.calories]),
    ...(["Protein", "Muscle & strength"].includes(category) ? [{ href: "/restaurants/high-protein", label: "High-protein fast food, ranked", kind: "Restaurants" }] : []),
    ...(["Eating out", "Weight loss", "Food guides"].includes(category) ? [{ href: "/restaurants/low-calorie", label: "Low-calorie fast food that fills you up", kind: "Restaurants" }] : []),
  ];
  const links = [...base, ...extra].slice(0, 6);
  return (
    <nav aria-label="Keep going" className="mt-12 rounded-[24px] bg-[#f7f9fc] p-6 ring-1 ring-[#e2e8f2]">
      <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#4a5878]">Keep going</p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="group flex h-full items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 ring-1 ring-[#e2e8f2] transition hover:ring-[#0066f5]">
              <span>
                <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{l.kind}</span>
                <span className="mt-0.5 block text-[15px] font-semibold text-[#0a1b4d]">{l.label}</span>
              </span>
              <span aria-hidden className="text-[#8592ad] transition group-hover:translate-x-0.5 group-hover:text-[#0066f5]">→</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A soft pitch placed mid-article. */
export function InlineCta({ category }: { category: string }) {
  const goal = CATEGORY_GOAL[category];
  return (
    <aside className="not-prose my-12 overflow-hidden rounded-[28px] bg-[#0a1b4d] text-white">
      <div className="relative p-7 sm:p-9 sm:pr-[200px]">
        <PlateRings className="absolute -bottom-24 -right-20 h-72 w-72 text-white/[0.07]" />
        <div className="absolute -bottom-28 right-7 hidden w-[150px] rotate-[5deg] sm:block">
          <Phone {...SCREEN.result} sizes="150px" />
        </div>
        <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/60">Skip the math</p>
        <p className="font-display relative mt-2 text-2xl font-bold leading-tight sm:text-[28px]">Point your camera at your plate. Get the calories and macros.</p>
        <p className="relative mt-3 max-w-lg text-[16px] leading-relaxed text-white/75">Point &amp; Eat estimates every food on your plate in seconds. {PRICING.freeScans} free scans, no card needed.</p>
        <div className="relative mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
          <GetAppButtons light />
        </div>
        {goal && (
          <Link href={goal.href} className="relative mt-5 inline-block text-[15px] font-semibold text-white/85 underline underline-offset-4 hover:text-white">
            {goal.label} →
          </Link>
        )}
      </div>
    </aside>
  );
}

export function categoryHref(name: string) {
  return `/blog/category/${categorySlug(name)}`;
}
