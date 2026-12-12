import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORY_GOAL, CategoryChips, PostCard } from "@/components/site/blog";
import { Breadcrumbs, Container, CtaBand, H1, JsonLd, Lead } from "@/components/site/ui";
import { SITE_URL } from "@/lib/site/config";
import { CATEGORIES, getCategory, getPosts, getPostsInCategory } from "@/lib/site/content";
import { breadcrumbLd, pageMeta } from "@/lib/site/seo";

export const dynamicParams = false;
export function generateStaticParams() {
  const posts = getPosts();
  return CATEGORIES.filter((c) => posts.some((p) => p.category === c.name)).map((c) => ({ category: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }) {
  const c = getCategory((await params).category);
  if (!c) return {};
  return pageMeta({ title: `${c.name} articles and guides`, description: `${c.blurb} Practical guides from the Point & Eat blog.`, path: `/blog/category/${c.slug}` });
}

export default async function CategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const c = getCategory((await params).category);
  if (!c) notFound();
  const posts = getPostsInCategory(c.name);
  const all = getPosts();
  const counts = Object.fromEntries(CATEGORIES.map((k) => [k.name, all.filter((p) => p.category === k.name).length]));
  const goal = CATEGORY_GOAL[c.name];
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/blog", label: "Blog" },
    { href: `/blog/category/${c.slug}`, label: c.name },
  ];
  const listLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${c.name} articles`,
    url: `${SITE_URL}/blog/category/${c.slug}`,
    hasPart: posts.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${SITE_URL}/blog/${p.slug}` })),
  };
  return (
    <>
      <JsonLd data={[listLd, breadcrumbLd(crumbs)]} />
      <section className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] pb-10 pt-10 sm:pt-14">
        <Container>
          <Breadcrumbs items={crumbs} />
          <H1 className="mt-8 text-[#0a1b4d]">{c.name}</H1>
          <Lead className="mt-4 max-w-2xl">{c.blurb}</Lead>
          {goal && (
            <Link href={goal.href} className="mt-5 inline-block text-[15px] font-semibold text-[#0066f5] hover:underline">
              {goal.label} →
            </Link>
          )}
          <div className="mt-8">
            <CategoryChips active={c.slug} counts={counts} />
          </div>
        </Container>
      </section>
      <section className="py-12 sm:py-16">
        <Container>
          <div className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((p, i) => (
              <PostCard key={p.slug} post={p} priority={i < 3} />
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title="Put it into practice." body="Point your camera at your next meal and see the calories and macros in seconds." />
    </>
  );
}
