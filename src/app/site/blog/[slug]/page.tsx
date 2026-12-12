import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Markdown } from "@/components/site/markdown";
import { Breadcrumbs, Container, CtaBand, JsonLd } from "@/components/site/ui";
import { BRAND, DISCLAIMER_SHORT, SITE_URL } from "@/lib/site/config";
import { getPost, getPosts } from "@/lib/site/content";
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

export default async function BlogPost({ params }: { params: Promise<{ slug: string }> }) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/blog", label: "Blog" },
    { href: `/blog/${post.slug}`, label: post.title },
  ];
  const related = getPosts()
    .filter((p) => p.slug !== post.slug)
    .slice(0, 3);
  const articleLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    image: `${SITE_URL}${post.image}`,
    datePublished: post.date,
    dateModified: post.date,
    author: { "@type": "Organization", name: `The ${BRAND.name} team`, url: SITE_URL },
    publisher: { "@type": "Organization", name: BRAND.name, logo: { "@type": "ImageObject", url: `${SITE_URL}/icons/icon-512.png` } },
    mainEntityOfPage: `${SITE_URL}/blog/${post.slug}`,
  };
  return (
    <>
      <JsonLd data={[articleLd, breadcrumbLd(crumbs), ...(post.faq.length ? [faqLd(post.faq)] : [])]} />
      <article>
        <header className="bg-[linear-gradient(180deg,#eef4fe,#ffffff)] pb-10 pt-10 sm:pt-14">
          <Container className="max-w-3xl">
            <Breadcrumbs items={crumbs.slice(0, 2)} />
            <p className="mt-8 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{post.category}</p>
            <h1 className="font-display mt-3 text-4xl font-extrabold leading-[1.08] sm:text-[52px]">{post.title}</h1>
            <p className="mt-5 text-xl leading-relaxed text-[#4a5878]">{post.description}</p>
            <p className="mt-5 text-sm text-[#4a5878]">
              By the {BRAND.name} team · {fmtDate(post.date)} · {post.readMinutes} min read
            </p>
          </Container>
          <Container className="mt-10 max-w-5xl">
            <div className="relative aspect-[16/8] overflow-hidden rounded-[32px]">
              <Image src={post.image} alt={post.imageAlt} fill priority sizes="(max-width: 1100px) 100vw, 1024px" className="object-cover" />
            </div>
          </Container>
        </header>
        <Container className="max-w-3xl pb-10">
          <Markdown>{post.body}</Markdown>
          {post.faq.length > 0 && (
            <section className="mt-14">
              <h2 className="font-display text-[1.75rem] font-bold">FAQ</h2>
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
          <p className="mt-12 rounded-2xl bg-[#f7f9fc] px-5 py-4 text-sm leading-relaxed text-[#4a5878]">
            This article is general information, not medical advice. {DISCLAIMER_SHORT}
          </p>
        </Container>
      </article>
      {related.length > 0 && (
        <section className="border-t border-[#e2e8f2] py-16">
          <Container>
            <h2 className="font-display text-2xl font-bold">Keep reading</h2>
            <div className="mt-8 grid gap-6 md:grid-cols-3">
              {related.map((p) => (
                <Link key={p.slug} href={`/blog/${p.slug}`} className="group">
                  <div className="relative aspect-[16/10] overflow-hidden rounded-[24px]">
                    <Image src={p.image} alt={p.imageAlt} fill sizes="(max-width: 768px) 100vw, 380px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
                  </div>
                  <h3 className="mt-4 text-lg font-bold leading-snug group-hover:text-[#0066f5]">{p.title}</h3>
                </Link>
              ))}
            </div>
          </Container>
        </section>
      )}
      <CtaBand title="Track it in seconds." body="Point your camera at your plate. Point & Eat estimates the calories and macros." />
    </>
  );
}
