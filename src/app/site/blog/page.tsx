import Image from "next/image";
import Link from "next/link";
import { CategoryChips, PostCard } from "@/components/site/blog";
import { BlogSearch } from "@/components/site/blog-search";
import { Container, CtaBand, Eyebrow, H2, JsonLd, PageHero } from "@/components/site/ui";
import { BRAND, SITE_URL } from "@/lib/site/config";
import { CATEGORIES, getPosts, getPostsBySlug } from "@/lib/site/content";
import { GOALS } from "@/lib/site/goals";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Nutrition blog: weight loss, muscle and running guides",
  description: "Practical, plain-language guides to losing weight, building muscle, fueling runs, hitting your protein goal and counting calories, from the Point & Eat team.",
  path: "/blog",
});

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

const START_HERE = [
  { goal: "weight-loss", title: "I want to lose weight", slugs: ["how-to-lose-weight-counting-calories", "calorie-deficit-explained", "how-many-calories-to-lose-weight"] },
  { goal: "muscle-gain", title: "I want to build muscle", slugs: ["what-to-eat-to-build-muscle", "how-to-lean-bulk", "how-much-protein-do-you-need"] },
  { goal: "runners", title: "I'm training for a run", slugs: ["how-many-calories-do-runners-need", "what-to-eat-before-a-run", "fueling-long-runs"] },
  { goal: "beginners", title: "I'm new to tracking", slugs: ["calorie-counting-for-beginners", "what-are-macros", "what-is-tdee"] },
];

export default function BlogIndex() {
  const posts = getPosts();
  const featured = posts.find((p) => p.slug === "how-to-lose-weight-counting-calories") ?? posts[0];
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.name, posts.filter((p) => p.category === c.name).length]));
  const listLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: `${BRAND.name} blog`,
    url: `${SITE_URL}/blog`,
    blogPost: posts.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${SITE_URL}/blog/${p.slug}`, datePublished: p.date })),
  };
  return (
    <>
      <JsonLd data={listLd} />
      <PageHero eyebrow="The Point & Eat blog" title="Eat smarter, track simpler." lead={`${posts.length} plain-language guides to losing weight, building muscle, fueling your training and understanding what's on your plate. No fads, no lectures.`} />
      <section className="pb-4 pt-2">
        <Container>
          <BlogSearch className="mb-10" />
          <CategoryChips counts={counts} />
        </Container>
      </section>

      {featured && (
        <section className="py-10 sm:py-14">
          <Container>
            <Link href={`/blog/${featured.slug}`} className="group grid items-center gap-8 lg:grid-cols-2">
              <div className="relative aspect-[16/10] overflow-hidden rounded-[32px]">
                <Image src={featured.image} alt={featured.imageAlt} fill priority sizes="(max-width: 1024px) 100vw, 560px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
              </div>
              <div>
                <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">Featured · {featured.category}</p>
                <h2 className="font-display mt-2 text-3xl font-bold leading-tight group-hover:text-[#0066f5] sm:text-4xl">{featured.title}</h2>
                <p className="mt-4 text-lg leading-relaxed text-[#4a5878]">{featured.description}</p>
                <p className="mt-4 text-sm text-[#4a5878]">
                  {fmtDate(featured.date)} · {featured.readMinutes} min read
                </p>
              </div>
            </Link>
          </Container>
        </section>
      )}

      {/* Start here: reading paths by goal */}
      <section className="bg-[#f7f9fc] py-16 sm:py-20">
        <Container>
          <Eyebrow>Start here</Eyebrow>
          <H2 className="mt-3">Pick your goal. Read these first.</H2>
          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {START_HERE.map((s) => {
              const goal = GOALS.find((g) => g.slug === s.goal);
              const list = getPostsBySlug(s.slugs);
              return (
                <div key={s.goal} className="flex flex-col rounded-[24px] bg-white p-6 ring-1 ring-[#e2e8f2]">
                  <h3 className="font-display text-xl font-bold">{s.title}</h3>
                  <ol className="mt-4 flex-1 space-y-3">
                    {list.map((p, i) => (
                      <li key={p.slug} className="flex gap-3">
                        <span className="brand-gradient flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white">{i + 1}</span>
                        <Link href={`/blog/${p.slug}`} className="text-[15px] font-medium leading-snug text-[#0a1b4d] hover:text-[#0066f5]">
                          {p.title}
                        </Link>
                      </li>
                    ))}
                  </ol>
                  {goal && (
                    <Link href={`/for/${goal.slug}`} className="mt-5 text-[14px] font-semibold text-[#0066f5] hover:underline">
                      Point &amp; Eat for {goal.name.toLowerCase()} →
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </Container>
      </section>

      {CATEGORIES.map((c) => {
        const list = posts.filter((p) => p.category === c.name && p.slug !== featured?.slug);
        if (!list.length) return null;
        return (
          <section key={c.slug} className="border-b border-[#e2e8f2] py-14 sm:py-16">
            <Container>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-2xl">
                  <h2 className="font-display text-[28px] font-bold leading-tight sm:text-[34px]">{c.name}</h2>
                  <p className="mt-2 text-[16px] text-[#4a5878]">{c.blurb}</p>
                </div>
                <Link href={`/blog/category/${c.slug}`} className="text-[15px] font-semibold text-[#0066f5] hover:underline">
                  All {counts[c.name]} articles →
                </Link>
              </div>
              <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
                {list.slice(0, 3).map((p) => (
                  <PostCard key={p.slug} post={p} />
                ))}
              </div>
            </Container>
          </section>
        );
      })}
      <CtaBand title="Put it into practice." body="Point your camera at your next meal and see the calories and macros in seconds." />
    </>
  );
}
