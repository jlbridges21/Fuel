import Image from "next/image";
import Link from "next/link";
import { Container, CtaBand, PageHero } from "@/components/site/ui";
import { getPosts } from "@/lib/site/content";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Blog: calorie counting, macros and eating well",
  description: "Plain-language guides to calorie counting, macros, protein, nutrition labels, eating out, meal prep and fueling workouts, from the Point & Eat team.",
  path: "/blog",
});

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export default function BlogIndex() {
  const [first, ...rest] = getPosts();
  return (
    <>
      <PageHero eyebrow="Blog" title="Eat smarter, track simpler." lead="Plain-language guides to calories, macros and everyday eating. No fads, no lectures." />
      <section className="py-12 sm:py-20">
        <Container>
          {first && (
            <Link href={`/blog/${first.slug}`} className="group grid items-center gap-8 lg:grid-cols-2">
              <div className="relative aspect-[16/10] overflow-hidden rounded-[32px]">
                <Image src={first.image} alt={first.imageAlt} fill priority sizes="(max-width: 1024px) 100vw, 560px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
              </div>
              <div>
                <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{first.category}</p>
                <h2 className="font-display mt-2 text-3xl font-bold leading-tight group-hover:text-[#0066f5] sm:text-4xl">{first.title}</h2>
                <p className="mt-4 text-lg leading-relaxed text-[#4a5878]">{first.description}</p>
                <p className="mt-4 text-sm text-[#4a5878]">
                  {fmtDate(first.date)} · {first.readMinutes} min read
                </p>
              </div>
            </Link>
          )}
          <div className="mt-16 grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((p) => (
              <Link key={p.slug} href={`/blog/${p.slug}`} className="group">
                <div className="relative aspect-[16/10] overflow-hidden rounded-[24px]">
                  <Image src={p.image} alt={p.imageAlt} fill sizes="(max-width: 640px) 100vw, 380px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
                </div>
                <p className="mt-4 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{p.category}</p>
                <h2 className="mt-1 text-xl font-bold leading-snug group-hover:text-[#0066f5]">{p.title}</h2>
                <p className="mt-2 line-clamp-2 text-[15px] text-[#4a5878]">{p.description}</p>
                <p className="mt-3 text-sm text-[#4a5878]">{p.readMinutes} min read</p>
              </Link>
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title="Put it into practice." body="Point your camera at your next meal and see the calories and macros in seconds." />
    </>
  );
}
