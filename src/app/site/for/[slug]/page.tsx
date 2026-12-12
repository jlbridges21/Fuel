import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PostCard } from "@/components/site/blog";
import { Breadcrumbs, Btn, Check, Container, CtaBand, Eyebrow, Faq, GetAppButtons, H1, H2, JsonLd, Lead } from "@/components/site/ui";
import { PRICING } from "@/lib/site/config";
import { getPostsBySlug } from "@/lib/site/content";
import { GOALS, GOAL_MEDIA, getGoal } from "@/lib/site/goals";
import { PhonePanel, PhoneTrio } from "@/components/site/phone";
import { appLd, breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

export const dynamicParams = false;
export function generateStaticParams() {
  return GOALS.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const g = getGoal((await params).slug);
  if (!g) return {};
  return pageMeta({ title: g.metaTitle, description: g.description, path: `/for/${g.slug}`, image: g.image });
}

export default async function GoalPage({ params }: { params: Promise<{ slug: string }> }) {
  const g = getGoal((await params).slug);
  if (!g) notFound();
  const posts = getPostsBySlug(g.posts);
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/for", label: "Goals" },
    { href: `/for/${g.slug}`, label: g.name },
  ];
  const media = GOAL_MEDIA[g.slug];
  const total = g.sampleDay?.rows.reduce((a, r) => [a[0] + r[2], a[1] + r[3]], [0, 0]);
  return (
    <>
      <JsonLd data={[appLd, breadcrumbLd(crumbs), faqLd(g.faq)]} />

      <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe,#ffffff)]">
        <Container className="relative grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <div>
            <Breadcrumbs items={crumbs.slice(0, 2)} />
            <div className="mt-6">
              <Eyebrow>{g.eyebrow}</Eyebrow>
            </div>
            <H1 className="mt-3 text-[#0a1b4d] lg:text-[54px]">{g.title}</H1>
            <Lead className="mt-5">{g.lead}</Lead>
            <GetAppButtons className="mt-8" />
            <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-[#4a5878]">
              <li className="flex items-center gap-2">
                <Check /> {PRICING.freeScans} free scans
              </li>
              <li className="flex items-center gap-2">
                <Check /> No ads
              </li>
              <li className="flex items-center gap-2">
                <Check /> Estimates you can edit
              </li>
            </ul>
          </div>
          {"people" in media.hero ? (
            <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] shadow-2xl shadow-[#0a1b4d]/15">
              <Image src={media.hero.people.src} alt={media.hero.people.alt} fill priority sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
            </div>
          ) : (
            <PhonePanel phones={media.hero.phones} priority className="shadow-2xl shadow-[#0a1b4d]/10" />
          )}
        </Container>
      </section>

      <section className="py-16 sm:py-20">
        <Container className="max-w-3xl text-center">
          <H2>{g.problem.title}</H2>
          <Lead className="mt-5">{g.problem.body}</Lead>
        </Container>
      </section>

      <section className="overflow-hidden bg-[linear-gradient(180deg,#ffffff,#eef4fe)] pb-16 sm:pb-24">
        <Container>
          <p className="text-center text-[13px] font-semibold uppercase tracking-[0.14em] text-[#0066f5]">Inside the app</p>
          <H2 className="mx-auto mt-3 max-w-3xl text-center text-[28px] sm:text-[38px]">{media.trioTitle}</H2>
          <PhoneTrio phones={media.trio} className="mt-12" />
        </Container>
      </section>

      <section className="bg-[#f7f9fc] py-16 sm:py-24">
        <Container>
          <div className="max-w-2xl">
            <Eyebrow>How Point &amp; Eat helps</Eyebrow>
            <H2 className="mt-3">Built for the way you actually eat.</H2>
          </div>
          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {g.how.map((h) => (
              <div key={h.title} className="rounded-[28px] bg-white p-7 ring-1 ring-[#e2e8f2]">
                <h3 className="font-display text-xl font-bold">{h.title}</h3>
                <p className="mt-2 text-[16px] leading-relaxed text-[#4a5878]">{h.body}</p>
                {h.href && (
                  <Link href={h.href} className="mt-4 inline-block text-[15px] font-semibold text-[#0066f5] hover:underline">
                    Learn more →
                  </Link>
                )}
              </div>
            ))}
          </div>
        </Container>
      </section>

      <section className="py-16 sm:py-24">
        <Container className="grid gap-12 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <Eyebrow>The playbook</Eyebrow>
            <H2 className="mt-3">{g.playbook.title}</H2>
            <Lead className="mt-4">{g.playbook.intro}</Lead>
            <div className="mt-8 rounded-[28px] bg-[#eef4fe] p-7">
              <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">Free tool</p>
              <p className="font-display mt-2 text-2xl font-bold">{g.tool.label}</p>
              <p className="mt-2 text-[16px] text-[#4a5878]">{g.tool.body}</p>
              <Btn href={g.tool.href} className="mt-5">
                Open the {g.tool.label.toLowerCase()}
              </Btn>
            </div>
          </div>
          <ol className="space-y-4">
            {g.playbook.steps.map((s, i) => (
              <li key={s.title} className="flex gap-5 rounded-[24px] border border-[#e2e8f2] p-6">
                <span className="brand-gradient font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white">{i + 1}</span>
                <div>
                  <h3 className="text-lg font-bold">{s.title}</h3>
                  <p className="mt-1 text-[16px] leading-relaxed text-[#4a5878]">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {g.sampleDay && total && (
        <section className="pb-16 sm:pb-24">
          <Container className="max-w-4xl">
            <H2 className="text-center">{g.sampleDay.title}</H2>
            <div className="mt-8 overflow-x-auto rounded-[24px] border border-[#e2e8f2]">
              <table className="w-full text-left text-[15px]">
                <thead className="bg-[#eef4fe] text-[#0a1b4d]">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Meal</th>
                    <th className="px-5 py-3 font-semibold">What</th>
                    <th className="px-5 py-3 text-right font-semibold">Calories</th>
                    <th className="px-5 py-3 text-right font-semibold">Protein</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8f2] text-[#2b3a5c]">
                  {g.sampleDay.rows.map(([meal, what, cal, p]) => (
                    <tr key={meal}>
                      <td className="px-5 py-3 font-semibold text-[#0a1b4d]">{meal}</td>
                      <td className="px-5 py-3">{what}</td>
                      <td className="px-5 py-3 text-right tabular-nums">~{cal}</td>
                      <td className="px-5 py-3 text-right tabular-nums">~{p} g</td>
                    </tr>
                  ))}
                  <tr className="bg-[#f7f9fc] font-semibold text-[#0a1b4d]">
                    <td className="px-5 py-3" colSpan={2}>
                      Total
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums">~{total[0].toLocaleString()}</td>
                    <td className="px-5 py-3 text-right tabular-nums">~{total[1]} g</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-center text-sm text-[#4a5878]">{g.sampleDay.note}</p>
          </Container>
        </section>
      )}

      {posts.length > 0 && (
        <section className="border-t border-[#e2e8f2] bg-[#f7f9fc] py-16 sm:py-24">
          <Container>
            <Eyebrow>Guides</Eyebrow>
            <H2 className="mt-3">Read up before you start.</H2>
            <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {posts.slice(0, 6).map((p) => (
                <PostCard key={p.slug} post={p} compact />
              ))}
            </div>
          </Container>
        </section>
      )}

      <Faq items={g.faq} />

      <section className="pb-4">
        <Container>
          <p className="text-center text-[13px] font-semibold uppercase tracking-[0.14em] text-[#4a5878]">Other goals</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {GOALS.filter((o) => o.slug !== g.slug).map((o) => (
              <Link key={o.slug} href={`/for/${o.slug}`} className="rounded-full bg-[#eef4fe] px-4 py-2 text-[14px] font-semibold text-[#0a1b4d] hover:bg-[#d6e6fd]">
                {o.name}
              </Link>
            ))}
          </div>
        </Container>
      </section>

      <CtaBand title="Your next meal is a snap away." body={`Start with ${PRICING.freeScans} free scans. No card, no typing.`} />
    </>
  );
}
