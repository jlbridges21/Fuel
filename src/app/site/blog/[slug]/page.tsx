import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORY_GOAL, InlineCta, PostCard, TopicLinks, categoryHref } from "@/components/site/blog";
import { Markdown } from "@/components/site/markdown";
import { Breadcrumbs, Container, CtaBand, GetAppButtons, JsonLd } from "@/components/site/ui";
import { BRAND, DISCLAIMER_SHORT, PRICING, SITE_URL } from "@/lib/site/config";
import { categorySlug, getPost, getPosts, getRelated } from "@/lib/site/content";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

export const dynamicParams = false;
export function generateStaticParams() {
  return getPosts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = getPost((await params).slug);
  if (!p) return {};
  return { ...pageMeta({ title: p.title, description: p.description, path: `/blog/${p.slug}`, image: p.image, type: "article" }), keywords: p.keywords };
}

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

/** Splits the body before its Nth H2 so a call to action can sit mid-article. */
function splitBody(body: string, n: number): [string, string] {
  const idx = [...body.matchAll(/^## /gm)].map((m) => m.index ?? 0);
  if (idx.length <= n) return [body, ""];
  return [body.slice(0, idx[n]), body.slice(idx[n])];
}

export default async function BlogPost({ params }: { params: Promise<{ slug: string }> }) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/blog", label: "Blog" },
    { href: categoryHref(post.category), label: post.category },
    { href: `/blog/${post.slug}`, label: post.title },
  ];
  const related = getRelated(post, 3);
  const goal = CATEGORY_GOAL[post.category];
  const [first, second] = splitBody(post.body, Math.min(3, Math.max(2, Math.floor(post.toc.length / 2))));
  const words = post.body.split(/\s+/).length;
  const articleLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    image: `${SITE_URL}${post.image}`,
    datePublished: post.date,
    dateModified: post.date,
    wordCount: words,
    articleSection: post.category,
    keywords: post.keywords.join(", "),
    author: { "@type": "Organization", name: `The ${BRAND.name} team`, url: `${SITE_URL}/about` },
    publisher: { "@type": "Organization", name: BRAND.name, logo: { "@type": "ImageObject", url: `${SITE_URL}/icons/icon-512.png` } },
    mainEntityOfPage: `${SITE_URL}/blog/${post.slug}`,
  };
  return (
    <>
      <JsonLd data={[articleLd, breadcrumbLd(crumbs), ...(post.faq.length ? [faqLd(post.faq)] : [])]} />
      <article>
        <header className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] pb-10 pt-10 sm:pt-14">
          <Container className="max-w-3xl">
            <Breadcrumbs items={crumbs.slice(0, 3)} />
            <Link href={categoryHref(post.category)} className="mt-8 inline-block text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5] hover:underline">
              {post.category}
            </Link>
            <h1 className="font-display mt-3 text-4xl font-extrabold leading-[1.08] sm:text-[52px]">{post.title}</h1>
            <p className="mt-5 text-xl leading-relaxed text-[#4a5878]">{post.description}</p>
            <p className="mt-5 text-sm text-[#4a5878]">
              By the <Link href="/about" className="font-semibold text-[#0a1b4d] hover:text-[#0066f5]">{BRAND.name} team</Link> · {fmtDate(post.date)} · {post.readMinutes} min read
            </p>
          </Container>
          <Container className="mt-10 max-w-5xl">
            <div className="relative aspect-[16/8] overflow-hidden rounded-[32px] bg-[#eef4fe]">
              <Image src={post.image} alt={post.imageAlt} fill priority sizes="(max-width: 1100px) 100vw, 1024px" className="object-cover" />
            </div>
          </Container>
        </header>

        <Container className="grid max-w-6xl grid-cols-1 gap-12 pb-10 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="mx-auto w-full min-w-0 max-w-3xl">
            {post.toc.length >= 3 && (
              <details className="mb-10 rounded-[24px] border border-[#e2e8f2] bg-[#f7f9fc] px-6 py-5 lg:hidden" open>
                <summary className="cursor-pointer text-[15px] font-semibold text-[#0a1b4d]">In this article</summary>
                <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[15px] text-[#4a5878] marker:text-[#0066f5]">
                  {post.toc.map((t) => (
                    <li key={t.id}>
                      <a href={`#${t.id}`} className="hover:text-[#0066f5]">
                        {t.text}
                      </a>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            <Markdown>{first}</Markdown>
            {second && (
              <>
                <InlineCta category={post.category} />
                <Markdown>{second}</Markdown>
              </>
            )}
            {post.faq.length > 0 && (
              <section className="mt-14" id="faq">
                <h2 className="font-display text-[1.75rem] font-bold">Frequently asked questions</h2>
                <div className="mt-5 divide-y divide-[#e2e8f2] rounded-[24px] border border-[#e2e8f2]">
                  {post.faq.map((f) => (
                    <div key={f.q} className="px-6 py-5">
                      <h3 className="text-[17px] font-semibold">{f.q}</h3>
                      <div className="mt-2 text-[16px] leading-relaxed text-[#4a5878]">
                        <Markdown>{f.a}</Markdown>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <TopicLinks category={post.category} />
            <div className="mt-6 flex gap-4 rounded-[24px] border border-[#e2e8f2] p-6">
              <Image src="/icons/icon-512.png" alt="" width={48} height={48} className="h-12 w-12 shrink-0 rounded-2xl" />
              <div>
                <p className="text-[15px] font-semibold text-[#0a1b4d]">Written by the {BRAND.name} team</p>
                <p className="mt-1 text-[15px] leading-relaxed text-[#4a5878]">
                  We build a food tracker that estimates calories and macros from a photo. Our guides draw on widely used public guidance, like the Dietary Guidelines for Americans and the National Academies&apos; nutrient recommendations. <Link href="/about" className="font-semibold text-[#0066f5] hover:underline">About us</Link>
                </p>
              </div>
            </div>
            <p className="mt-6 rounded-2xl bg-[#f7f9fc] px-5 py-4 text-sm leading-relaxed text-[#4a5878]">
              This article is general information, not medical advice. {DISCLAIMER_SHORT}
            </p>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-6">
              {post.toc.length >= 3 && (
                <nav aria-label="In this article" className="rounded-[24px] border border-[#e2e8f2] p-5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#4a5878]">In this article</p>
                  <ol className="mt-3 space-y-2 text-[14px] leading-snug">
                    {post.toc.map((t) => (
                      <li key={t.id}>
                        <a href={`#${t.id}`} className="text-[#4a5878] hover:text-[#0066f5]">
                          {t.text}
                        </a>
                      </li>
                    ))}
                    {post.faq.length > 0 && (
                      <li>
                        <a href="#faq" className="text-[#4a5878] hover:text-[#0066f5]">
                          FAQ
                        </a>
                      </li>
                    )}
                  </ol>
                </nav>
              )}
              <Link href="/blog/search" className="flex items-center gap-3 rounded-2xl border border-[#e2e8f2] px-4 py-3 text-[14px] font-medium text-[#4a5878] hover:border-[#0066f5] hover:text-[#0066f5]">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" />
                </svg>
                Search all guides
              </Link>
              <div className="brand-gradient rounded-[24px] p-5 text-white">
                <p className="font-display text-xl font-bold leading-tight">Track it with a photo.</p>
                <p className="mt-2 text-[14px] leading-relaxed text-white/80">Calories and macros, estimated in seconds. {PRICING.freeScans} free scans.</p>
                <GetAppButtons light className="mt-4 [&_a]:h-10 [&_a]:px-4 [&_a]:text-sm [&_a:nth-child(2)]:hidden" />
                {goal && (
                  <Link href={goal.href} className="mt-3 block text-[13px] font-semibold text-white/85 underline underline-offset-4">
                    {goal.label}
                  </Link>
                )}
              </div>
            </div>
          </aside>
        </Container>
      </article>
      {related.length > 0 && (
        <section className="border-t border-[#e2e8f2] py-16">
          <Container>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className="font-display text-2xl font-bold">Keep reading</h2>
              <Link href={`/blog/category/${categorySlug(post.category)}`} className="text-[15px] font-semibold text-[#0066f5] hover:underline">
                More in {post.category} →
              </Link>
            </div>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {related.map((p) => (
                <PostCard key={p.slug} post={p} compact />
              ))}
            </div>
          </Container>
        </section>
      )}
      <CtaBand title="Track it in seconds." body="Point your camera at your plate. Point & Eat estimates the calories and macros." />
    </>
  );
}
