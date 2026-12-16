import Image from "next/image";
import Link from "next/link";
import { PlateRings } from "@/components/home/brand-header";
import { AppDemo } from "@/components/site/app-demo";
import { Phone, PhonePanel } from "@/components/site/phone";
import { PEOPLE, RECORDING, SCREEN } from "@/lib/site/app-media";
import { Btn, Check, Container, CtaBand, Eyebrow, Faq, GetAppButtons, H1, H2, JsonLd, Lead } from "@/components/site/ui";
import { PRICING } from "@/lib/site/config";
import { getPosts } from "@/lib/site/content";
import { FEATURES } from "@/lib/site/features";
import { GOALS } from "@/lib/site/goals";
import { TOOLS } from "@/lib/site/tools";
import { appLd, faqLd, pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "AI Calorie Tracker: Count Calories From a Photo | Point & Eat",
  description: `Point & Eat is an AI calorie counter app: snap a photo of your meal and get estimated calories, protein, carbs and fat in seconds. Scan labels, log by voice. ${PRICING.freeScans} free scans.`,
  absoluteTitle: true,
  path: "/",
});

const FAQ = [
  { q: "What is an AI calorie tracker?", a: "An AI calorie tracker estimates the calories and macros in a meal from a photo, a voice note or a short description, instead of making you search a food database and type in every ingredient. Point & Eat identifies the foods on your plate, estimates portions, and shows calories, protein, carbs and fat for you to check and log." },
  { q: "Can an app count calories from a picture?", a: "Yes, as an estimate. Point & Eat looks at a photo of your meal, identifies the foods and portions, and estimates the calories and macros in seconds. Photos can miss hidden oils, sauces and portions that are hard to see, so every item is editable. For packaged food, scanning the nutrition label uses the exact printed numbers." },
  { q: "How does Point & Eat work?", a: "Take a photo of your meal and Point & Eat estimates the foods, portions, calories and macros. You can also scan a nutrition label or barcode, describe a meal by voice or text, or pick a restaurant item. Review it, adjust anything, and log it." },
  { q: "Are the calorie estimates accurate?", a: "They're estimates, and they can be wrong, especially for hidden oils, sauces and portions that are hard to see. Every item is editable, and for packaged food the label scan uses the exact printed numbers." },
  { q: "How much does it cost?", a: `Start with ${PRICING.freeScans} free scans, no payment needed. After that it's ${PRICING.annual.price} a year or ${PRICING.monthly.price} a month.` },
  { q: "Do you sell my data?", a: "No. We don't sell your personal information and we don't show ads. Read our Privacy Policy for the details." },
  { q: "Is Point & Eat medical advice?", a: "No. It's a tracking tool that gives estimates. Talk to a doctor or registered dietitian about your diet and health." },
];

const STEPS = [
  { n: "1", word: "Point.", body: "Open the camera and point it at your plate, a label, or a barcode.", shot: SCREEN.camera },
  { n: "2", word: "Snap.", body: "Point & Eat estimates every food, its portion, and the calories and macros.", shot: SCREEN.analyzing },
  { n: "3", word: "Eat.", body: "Check it, tweak anything, log it. Then enjoy your meal.", shot: SCREEN.result },
];

export default function HomePage() {
  const all = getPosts();
  const pick = ["how-to-lose-weight-counting-calories", "how-to-lean-bulk", "how-many-calories-do-runners-need", "how-much-protein-do-you-need", "calorie-counting-for-beginners", "high-protein-breakfast-ideas"];
  const posts = pick.map((s) => all.find((p) => p.slug === s)).filter((p) => !!p).concat(all).filter((p, i, a) => a.indexOf(p) === i).slice(0, 6);
  return (
    <>
      <JsonLd data={[appLd, faqLd(FAQ)]} />

      {/* Hero */}
      <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe_0%,#ffffff_75%)]">
        <PlateRings className="absolute -right-40 -top-40 h-[36rem] w-[36rem] text-[#0066f5]/[0.06]" />
        <Container className="relative grid items-center gap-12 py-14 sm:py-20 lg:grid-cols-[1.15fr_1fr] lg:py-24">
          <div>
            <Eyebrow>AI calorie tracker &amp; macro counter</Eyebrow>
            <H1 className="mt-4 text-[#0a1b4d] lg:text-[50px] xl:text-[58px]">
              <span className="lg:whitespace-nowrap">Point at your plate.</span>
              <br />
              <span className="bg-[linear-gradient(135deg,#0a9bff,#0066f5_45%,#0b2c96)] bg-clip-text pr-2 text-transparent lg:whitespace-nowrap">Know what&apos;s on it.</span>
            </H1>
            <Lead className="mt-6 max-w-xl">Snap a photo and Point &amp; Eat estimates the calories, protein, carbs and fat in seconds. Scan a label, say what you ate, or pick from a restaurant menu. Food tracking without the busywork.</Lead>
            <GetAppButtons className="mt-8" />
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-[#4a5878]">
              <li className="flex items-center gap-2">
                <Check /> {PRICING.freeScans} free scans
              </li>
              <li className="flex items-center gap-2">
                <Check /> No ads
              </li>
              <li className="flex items-center gap-2">
                <Check /> We don&apos;t sell your data
              </li>
            </ul>
          </div>
          <div className="relative pb-10 lg:pb-0">
            <div className="relative aspect-[4/3] overflow-hidden rounded-[36px] shadow-[0_40px_80px_-30px_rgb(10_27_77/0.45)]">
              <Image src={PEOPLE.scan.src} alt={PEOPLE.scan.alt} fill priority sizes="(max-width: 1024px) 100vw, 600px" className="object-cover" />
            </div>
            <div className="absolute -bottom-6 -left-2 w-[34%] max-w-[190px] sm:-left-8 lg:-bottom-12">
              <Phone {...RECORDING.snap} priority sizes="190px" />
            </div>
          </div>
        </Container>
      </section>

      {/* Ways to log */}
      <section className="border-y border-[#e2e8f2] bg-white">
        <Container className="flex flex-wrap items-center justify-center gap-x-10 gap-y-3 py-6 text-[15px] font-semibold text-[#4a5878]">
          <span className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#0066f5]">Log it your way</span>
          {["Photo", "Nutrition label", "Barcode", "Voice", "Text", "50+ restaurant chains", "One-tap repeats"].map((w) => (
            <span key={w}>{w}</span>
          ))}
        </Container>
      </section>

      {/* Point. Snap. Eat. */}
      <section className="py-20 sm:py-28">
        <Container>
          <div className="mx-auto max-w-2xl text-center">
            <Eyebrow>How it works</Eyebrow>
            <H2 className="mt-3">Point. Snap. Eat.</H2>
            <Lead className="mt-4">Three steps, a few seconds. Logging a meal should take less time than eating it.</Lead>
          </div>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.n} className="group overflow-hidden rounded-[28px] border border-[#e2e8f2] bg-white shadow-[0_20px_40px_-30px_rgb(10_27_77/0.4)]">
                <div className="relative">
                  <PhonePanel phones={[s.shot]} className="rounded-none ring-0" />
                  <span className="brand-gradient font-display absolute left-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold text-white shadow-lg">{s.n}</span>
                </div>
                <div className="p-6">
                  <h3 className="font-display text-2xl font-bold">{s.word}</h3>
                  <p className="mt-2 text-[16px] leading-relaxed text-[#4a5878]">{s.body}</p>
                </div>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* What it is, in the words people search with */}
      <section className="border-t border-[#e2e8f2] bg-[#f7f9fc] py-20 sm:py-24">
        <Container className="grid gap-12 lg:grid-cols-2">
          <div>
            <Eyebrow>Calorie counter app</Eyebrow>
            <H2 className="mt-3">An AI calorie tracker that counts calories from a photo.</H2>
            <Lead className="mt-4">Most calorie counter apps make you search a database and type in every ingredient. Point &amp; Eat does the typing for you.</Lead>
          </div>
          <div className="space-y-5 text-[17px] leading-relaxed text-[#4a5878]">
            <p>
              Take a picture of your plate and Point &amp; Eat estimates each food, its portion, and the calories, protein, carbs and fat. It works as a <Link href="/features/photo-scan" className="font-semibold text-[#0066f5] hover:underline">photo calorie counter</Link>, a <Link href="/features/label-scan" className="font-semibold text-[#0066f5] hover:underline">nutrition label and barcode scanner</Link>, and a <Link href="/features/voice" className="font-semibold text-[#0066f5] hover:underline">voice food log</Link>, so every meal takes seconds.
            </p>
            <p>
              As a macro tracker it keeps a running total against <Link href="/features/goals" className="font-semibold text-[#0066f5] hover:underline">your own calorie and macro targets</Link>, whether you want to <Link href="/for/weight-loss" className="font-semibold text-[#0066f5] hover:underline">lose weight</Link>, <Link href="/for/muscle-gain" className="font-semibold text-[#0066f5] hover:underline">build muscle</Link> or <Link href="/for/high-protein" className="font-semibold text-[#0066f5] hover:underline">hit a protein goal</Link>. Eating out? Pick your order from <Link href="/restaurants" className="font-semibold text-[#0066f5] hover:underline">popular restaurant menus</Link>.
            </p>
            <p>
              Not sure what your target should be? Start with the free <Link href="/calorie-calculator" className="font-semibold text-[#0066f5] hover:underline">calorie calculator</Link>, then track it with a photo.
            </p>
          </div>
        </Container>
      </section>

      {/* Watch it work: the real app recording */}
      <section className="relative overflow-hidden bg-[#0a1b4d] py-20 text-white sm:py-28">
        <PlateRings className="absolute -left-32 -top-32 h-[30rem] w-[30rem] text-white/[0.04]" />
        <Container className="relative">
          <div className="mx-auto max-w-2xl text-center">
            <Eyebrow light>Watch it work</Eyebrow>
            <H2 className="mt-3 text-white">A burrito bowl, logged in seconds.</H2>
            <p className="mt-5 text-lg leading-relaxed text-white/75">This is the actual app, recorded on an iPhone. Tap a step to jump to it.</p>
          </div>
          <AppDemo tone="dark" className="mx-auto mt-14 max-w-5xl" />
        </Container>
      </section>

      {/* Goals */}
      <section className="py-20 sm:py-28">
        <Container>
          <div className="mx-auto max-w-2xl text-center">
            <Eyebrow>Built for your goal</Eyebrow>
            <H2 className="mt-3">Losing, building, running or just eating better.</H2>
            <Lead className="mt-4">Same camera, different targets. Point &amp; Eat sets calories and macros for what you&apos;re working toward.</Lead>
          </div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {GOALS.map((g) => (
              <Link key={g.slug} href={`/for/${g.slug}`} className="group rounded-[24px] border border-[#e2e8f2] bg-white p-5 transition hover:-translate-y-0.5 hover:border-[#0066f5]/40 hover:shadow-[0_20px_40px_-30px_rgb(10_27_77/0.5)]">
                <p className="font-display text-lg font-bold group-hover:text-[#0066f5]">{g.name}</p>
                <p className="mt-1 text-[14px] leading-snug text-[#4a5878]">{g.short}</p>
              </Link>
            ))}
          </div>
        </Container>
      </section>

      {/* Features */}
      <section className="bg-[#f7f9fc] py-20 sm:py-28">
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <Eyebrow>Features</Eyebrow>
              <H2 className="mt-3">Everything you need to track. Nothing you don&apos;t.</H2>
            </div>
            <Btn href="/features" variant="secondary">
              All features
            </Btn>
          </div>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <Link key={f.slug} href={`/features/${f.slug}`} className="group overflow-hidden rounded-[28px] bg-white ring-1 ring-[#e2e8f2] transition hover:-translate-y-0.5 hover:shadow-[0_30px_50px_-30px_rgb(10_27_77/0.45)]">
                <PhonePanel phones={[f.phones.find((p) => !p.video) ?? f.phones[0]]} className="aspect-[16/10] rounded-none ring-0" />
                <div className="p-6">
                  <h3 className="text-lg font-bold">{f.name}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-[#4a5878]">{f.short}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-[15px] font-semibold text-[#0066f5]">
                    Learn more <span aria-hidden className="transition group-hover:translate-x-0.5">→</span>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </Container>
      </section>

      {/* Honest estimates + privacy */}
      <section className="py-20 sm:py-28">
        <Container className="grid gap-6 lg:grid-cols-2">
          <div className="relative overflow-hidden rounded-[32px] bg-[#eef4fe] p-8 sm:p-12 sm:pr-[230px]">
            <div className="absolute -bottom-24 right-8 hidden w-[190px] sm:block">
              <Phone {...SCREEN.detail} sizes="190px" />
            </div>
            <Eyebrow>Straight answers</Eyebrow>
            <h2 className="font-display mt-3 text-3xl font-bold sm:text-4xl">Estimates you can check.</h2>
            <p className="mt-4 text-[17px] leading-relaxed text-[#4a5878]">A photo can&apos;t see the oil in the pan. So every result is labeled as an estimate, every food is editable, and when accuracy matters the label scan uses the numbers printed on the package.</p>
            <ul className="mt-6 space-y-3 text-[16px]">
              {["Each food listed with its own portion", "Edit, add or remove anything before you log", "Label and barcode scans use published numbers"].map((t) => (
                <li key={t} className="flex gap-3">
                  <Check /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative overflow-hidden rounded-[32px] bg-[#0a1b4d] p-8 text-white sm:p-12">
            <PlateRings className="absolute -bottom-24 -right-24 h-80 w-80 text-white/[0.06]" />
            <Eyebrow light>Privacy</Eyebrow>
            <h2 className="font-display relative mt-3 text-3xl font-bold sm:text-4xl">Your food log is yours.</h2>
            <p className="relative mt-4 text-[17px] leading-relaxed text-white/75">What you eat is personal. We built Point &amp; Eat to treat it that way.</p>
            <ul className="relative mt-6 space-y-3 text-[16px] text-white/90">
              {["No ads, and we don't sell your data", "Export everything as a spreadsheet, any time", "Delete your account and data from Settings"].map((t) => (
                <li key={t} className="flex gap-3">
                  <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0" fill="none" aria-hidden>
                    <circle cx="10" cy="10" r="10" fill="rgb(255 255 255 / 0.15)" />
                    <path d="M6 10.2l2.6 2.6L14 7.4" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {t}
                </li>
              ))}
            </ul>
            <p className="relative mt-8 text-sm text-white/60">
              Read our <Link href="/privacy" className="font-semibold text-white underline underline-offset-4">Privacy Policy</Link> and, for Washington residents, our{" "}
              <Link href="/consumer-health-data-privacy" className="font-semibold text-white underline underline-offset-4">
                Consumer Health Data Privacy Policy
              </Link>
              .
            </p>
          </div>
        </Container>
      </section>

      {/* Founders */}
      <section className="pb-20 sm:pb-28">
        <Container className="grid items-center gap-10 lg:grid-cols-2">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[32px]">
            <Image src="/brand/photos/site/about-family.jpg" alt="A family sharing a meal at home" fill sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
          </div>
          <div>
            <Eyebrow>Our story</Eyebrow>
            <H2 className="mt-3">Built by a father and son.</H2>
            <Lead className="mt-5">We wanted to know what was on our plates without spending ten minutes a meal searching databases. So we built the app we wanted: point, snap, and get back to dinner.</Lead>
            <Btn href="/about" variant="secondary" className="mt-8">
              Read our story
            </Btn>
          </div>
        </Container>
      </section>

      {/* Pricing teaser */}
      <section className="bg-[#f7f9fc] py-20 sm:py-24">
        <Container className="grid items-center gap-10 lg:grid-cols-[1fr_auto]">
          <div>
            <Eyebrow>Pricing</Eyebrow>
            <H2 className="mt-3">Try {PRICING.freeScans} scans free.</H2>
            <Lead className="mt-4 max-w-xl">No payment needed to start. Then {PRICING.annual.price} a year (about {PRICING.annual.perMonth} a month) or {PRICING.monthly.price} a month. Cancel anytime in your Apple account.</Lead>
          </div>
          <Btn href="/pricing">See plans</Btn>
        </Container>
      </section>

      {/* Free tools */}
      <section className="py-20 sm:py-24">
        <Container className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-center">
          <div>
            <Eyebrow>Free tools</Eyebrow>
            <H2 className="mt-3">Know your numbers first.</H2>
            <Lead className="mt-4">Free calculators for calories, maintenance, protein and weight-loss pace, built on the same formulas as the app.</Lead>
            <Btn href="/tools" variant="secondary" className="mt-8">
              All free tools
            </Btn>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {TOOLS.map((t) => (
              <Link key={t.href} href={t.href} className="group rounded-[24px] bg-[#eef4fe] p-6 transition hover:bg-[#d6e6fd]">
                <p className="text-lg font-bold group-hover:text-[#0066f5]">{t.name}</p>
                <p className="mt-1 text-[15px] text-[#4a5878]">{t.short}</p>
              </Link>
            ))}
          </div>
        </Container>
      </section>

      {/* Blog */}
      {posts.length > 0 && (
        <section className="py-20 sm:py-28">
          <Container>
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <Eyebrow>From the blog</Eyebrow>
                <H2 className="mt-3">Guides for every goal.</H2>
              </div>
              <Btn href="/blog" variant="secondary">
                All articles
              </Btn>
            </div>
            <div className="mt-12 grid gap-x-6 gap-y-12 md:grid-cols-3">
              {posts.map((p) => (
                <Link key={p.slug} href={`/blog/${p.slug}`} className="group">
                  <div className="relative aspect-[16/10] overflow-hidden rounded-[24px]">
                    <Image src={p.image} alt={p.imageAlt} fill sizes="(max-width: 768px) 100vw, 380px" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
                  </div>
                  <p className="mt-4 text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">{p.category}</p>
                  <h3 className="mt-1 text-xl font-bold leading-snug group-hover:text-[#0066f5]">{p.title}</h3>
                  <p className="mt-2 line-clamp-2 text-[15px] text-[#4a5878]">{p.description}</p>
                </Link>
              ))}
            </div>
          </Container>
        </section>
      )}

      <Faq items={FAQ} />
      <CtaBand title="Your next meal is a snap away." body={`Start with ${PRICING.freeScans} free scans. No card, no typing.`} />
    </>
  );
}
