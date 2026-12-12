import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs, Container, CtaBand, Eyebrow, Faq, GetAppButtons, H1, H2, JsonLd, Lead } from "@/components/site/ui";
import { PRICING } from "@/lib/site/config";
import { PostList } from "@/components/site/blog";
import { AppDemo } from "@/components/site/app-demo";
import { PhonePanel, PhoneTrio } from "@/components/site/phone";
import { PEOPLE, SCREEN, type Shot } from "@/lib/site/app-media";
import { getPostsBySlug } from "@/lib/site/content";
import { FEATURES, getFeature } from "@/lib/site/features";
import { GOALS } from "@/lib/site/goals";
import { breadcrumbLd, faqLd, pageMeta } from "@/lib/site/seo";

const EXTRA: Record<string, { title: string; phones: Shot[] }> = {
  "photo-scan": { title: "Every food, itemized and editable.", phones: [SCREEN.analyzing, SCREEN.detail, SCREEN.homeScrolled] },
  goals: { title: "From your goal to your daily plan.", phones: [SCREEN.goal, SCREEN.plan, SCREEN.goals] },
  progress: { title: "Trends you can actually read.", phones: [SCREEN.weight, SCREEN.progress, SCREEN.reminders] },
};

const FEATURE_POSTS: Record<string, string[]> = {
  "photo-scan": ["how-to-log-meals-with-photos", "portion-sizes-without-a-scale", "hidden-calories", "calorie-counting-for-beginners"],
  "label-scan": ["how-to-read-a-nutrition-label", "high-protein-snacks", "protein-in-common-foods", "hidden-calories"],
  voice: ["how-to-stay-consistent-tracking-food", "how-to-track-homemade-meals", "calorie-counting-for-beginners", "meal-prep-for-easy-tracking"],
  restaurants: ["healthy-fast-food-orders", "how-to-track-calories-eating-out", "calories-in-coffee-drinks", "calories-in-alcohol"],
  goals: ["what-is-tdee", "how-many-calories-to-lose-weight", "macros-for-muscle-gain", "how-much-protein-do-you-need"],
  progress: ["why-weight-fluctuates-daily", "weight-loss-plateau", "weekend-overeating", "how-to-keep-weight-off"],
};

export const dynamicParams = false;
export function generateStaticParams() {
  return FEATURES.map((f) => ({ slug: f.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const f = getFeature((await params).slug);
  if (!f) return {};
  return pageMeta({ title: f.metaTitle, description: f.description, path: `/features/${f.slug}`, image: f.og });
}

export default async function FeaturePage({ params }: { params: Promise<{ slug: string }> }) {
  const f = getFeature((await params).slug);
  if (!f) notFound();
  const crumbs = [
    { href: "/", label: "Home" },
    { href: "/features", label: "Features" },
    { href: `/features/${f.slug}`, label: f.name },
  ];
  const others = FEATURES.filter((o) => o.slug !== f.slug).slice(0, 3);
  return (
    <>
      <JsonLd data={[breadcrumbLd(crumbs), faqLd(f.faq)]} />
      <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe,#ffffff)]">
        <Container className="grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-2 lg:py-20">
          <div>
            <Breadcrumbs items={crumbs} />
            <Eyebrow>{f.name}</Eyebrow>
            <H1 className="mt-3 text-[#0a1b4d] lg:text-[52px]">{f.title}</H1>
            <Lead className="mt-5">{f.lead}</Lead>
            <GetAppButtons className="mt-8" />
          </div>
          <PhonePanel phones={f.phones} priority className="shadow-2xl shadow-[#0a1b4d]/10" />
        </Container>
      </section>

      <section className="py-16 sm:py-24">
        <Container>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {f.points.map((p) => (
              <div key={p.title} className="rounded-[24px] border border-[#e2e8f2] bg-white p-6">
                <h2 className="text-lg font-bold">{p.title}</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-[#4a5878]">{p.body}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {f.slug === "photo-scan" && (
        <section className="pb-16 sm:pb-24">
          <Container>
            <div className="mx-auto max-w-2xl text-center">
              <Eyebrow>Watch it work</Eyebrow>
              <H2 className="mt-3 text-[30px] sm:text-[38px]">From plate to log in a few taps.</H2>
              <Lead className="mt-4 text-[17px] sm:text-lg">The real app, recorded on an iPhone. Tap any step to jump to it.</Lead>
            </div>
            <div className="mt-12 rounded-[32px] bg-[radial-gradient(120%_90%_at_50%_0%,#ffffff_0%,#eef4fe_55%,#d6e6fd_100%)] px-5 py-10 ring-1 ring-[#d6e6fd] sm:px-10 lg:py-14">
              <AppDemo className="mx-auto max-w-4xl" />
            </div>
          </Container>
        </section>
      )}
      {EXTRA[f.slug] && (
        <section className="overflow-hidden pb-16 sm:pb-24">
          <Container>
            <H2 className="text-center text-[30px] sm:text-[38px]">{EXTRA[f.slug].title}</H2>
            <PhoneTrio phones={EXTRA[f.slug].phones} className="mt-12" />
          </Container>
        </section>
      )}
      {f.slug === "voice" && (
        <section className="pb-16 sm:pb-24">
          <Container className="grid items-center gap-10 lg:grid-cols-2">
            <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] shadow-[0_30px_60px_-35px_rgb(10_27_77/0.5)]">
              <Image src={PEOPLE.breakfast.src} alt={PEOPLE.breakfast.alt} fill sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
            </div>
            <div>
              <Eyebrow>Real example</Eyebrow>
              <H2 className="mt-3 text-[30px] sm:text-[38px]">&ldquo;Two eggs, toast with butter and a latte.&rdquo;</H2>
              <Lead className="mt-4 text-[17px] sm:text-lg">That sentence became a logged breakfast with each item estimated separately: the eggs, the toast, the butter and the latte. Edit any line if your portions were different.</Lead>
            </div>
          </Container>
        </section>
      )}

      <section className="bg-[#f7f9fc] py-16 sm:py-24">
        <Container className="max-w-4xl">
          <H2 className="text-center">How to use it</H2>
          <ol className="mt-10 grid gap-5 sm:grid-cols-3">
            {f.steps.map((s, i) => (
              <li key={s} className="rounded-[24px] bg-white p-6 ring-1 ring-[#e2e8f2]">
                <span className="brand-gradient font-display flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold text-white">{i + 1}</span>
                <p className="mt-4 text-[16px] leading-relaxed">{s}</p>
              </li>
            ))}
          </ol>
          <p className="mt-8 text-center text-sm text-[#4a5878]">Calories and nutrients are estimates and can be wrong. Point &amp; Eat is not medical advice.</p>
        </Container>
      </section>

      <Faq items={f.faq} />
      <section className="pb-16">
        <Container className="grid max-w-5xl gap-10 md:grid-cols-[1fr_1.3fr]">
          <div>
            <h2 className="font-display text-2xl font-bold">Who uses {f.name.toLowerCase()}</h2>
            <div className="mt-5 flex flex-wrap gap-2">
              {GOALS.filter((g) => g.how.some((h) => h.href === `/features/${f.slug}`)).map((g) => (
                <Link key={g.slug} href={`/for/${g.slug}`} className="rounded-full bg-[#eef4fe] px-4 py-2 text-[14px] font-semibold text-[#0a1b4d] hover:bg-[#d6e6fd]">
                  {g.name}
                </Link>
              ))}
            </div>
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold">Related guides</h2>
            <div className="mt-5">
              <PostList posts={getPostsBySlug(FEATURE_POSTS[f.slug] ?? []).slice(0, 4)} />
            </div>
          </div>
        </Container>
      </section>

      <section className="pb-8">
        <Container>
          <h2 className="font-display text-2xl font-bold">More ways to log</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {others.map((o) => (
              <Link key={o.slug} href={`/features/${o.slug}`} className="group rounded-[24px] border border-[#e2e8f2] p-6 transition hover:border-[#0066f5]/40 hover:bg-[#eef4fe]/50">
                <p className="font-bold group-hover:text-[#0066f5]">{o.name}</p>
                <p className="mt-1.5 text-[15px] text-[#4a5878]">{o.short}</p>
              </Link>
            ))}
          </div>
        </Container>
      </section>
      <CtaBand title="Log your next meal in seconds." body={`Start with ${PRICING.freeScans} free scans. No payment needed.`} />
    </>
  );
}
