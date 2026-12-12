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
  Protein: { href: "/for/high-protein", label: "Point & Eat for high-protein eating" },
  "Nutrition basics": { href: "/for/beginners", label: "Point & Eat for beginners" },
  "Eating out": { href: "/for/busy-people", label: "Point & Eat for busy people" },
  "Meal planning": { href: "/for/busy-people", label: "Point & Eat for busy people" },
  "Food guides": { href: "/for/healthy-eating", label: "Point & Eat for eating healthier" },
  "Healthy habits": { href: "/for/beginners", label: "Point & Eat for beginners" },
};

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
