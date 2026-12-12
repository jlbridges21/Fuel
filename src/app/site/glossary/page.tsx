import { Markdown } from "@/components/site/markdown";
import { Container, CtaBand, JsonLd, PageHero } from "@/components/site/ui";
import { SITE_URL } from "@/lib/site/config";
import Link from "next/link";
import { getGlossary, getPostsBySlug } from "@/lib/site/content";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Nutrition glossary: calories, macros and diet terms explained",
  description: "Plain-language definitions of nutrition and diet terms: TDEE, BMR, macros, calorie deficit, bulking, cutting, NEAT, glycogen, fiber and more.",
  path: "/glossary",
});

/** Each term's go-to guide, so the glossary feeds readers into the blog and tools. */
const TERM_GUIDES: Record<string, string> = {
  "added-sugars": "hidden-calories",
  alcohol: "calories-in-alcohol",
  amdr: "what-are-macros",
  bmr: "bmr-vs-tdee",
  "body-recomposition": "body-recomposition",
  bulk: "how-to-lean-bulk",
  calorie: "calorie-counting-for-beginners",
  "calorie-deficit": "calorie-deficit-explained",
  "calorie-surplus": "how-many-calories-to-build-muscle",
  "carb-loading": "carb-loading",
  carbohydrate: "what-are-macros",
  "complete-protein": "vegetarian-protein-sources",
  cut: "how-to-cut",
  "daily-value-dv": "how-to-read-a-nutrition-label",
  electrolytes: "hydration-for-runners",
  "energy-balance": "does-calorie-counting-work",
  "energy-density": "high-volume-low-calorie-foods",
  fat: "what-are-macros",
  fiber: "high-fiber-foods",
  glycogen: "fueling-long-runs",
  "hand-portions": "portion-sizes-without-a-scale",
  hydration: "hydration-for-runners",
  "lean-mass": "body-recomposition",
  leucine: "protein-timing",
  "macro-split": "macros-for-muscle-gain",
  macronutrients: "what-are-macros",
  "maintenance-calories": "how-to-keep-weight-off",
  "meal-prep": "meal-prep-for-easy-tracking",
  "metabolic-adaptation": "weight-loss-plateau",
  neat: "what-is-tdee",
  plateau: "weight-loss-plateau",
  protein: "how-much-protein-do-you-need",
  rda: "how-much-protein-do-you-need",
  refeed: "weight-loss-plateau",
  satiety: "how-to-lose-weight-without-being-hungry",
  "serving-size": "how-to-read-a-nutrition-label",
  tdee: "what-is-tdee",
  "volume-eating": "high-volume-low-calorie-foods",
  "water-weight": "why-weight-fluctuates-daily",
};
const TERM_TOOLS: Record<string, { href: string; label: string }> = {
  bmr: { href: "/tools/tdee-calculator", label: "TDEE calculator" },
  tdee: { href: "/tools/tdee-calculator", label: "TDEE calculator" },
  "mifflin-st-jeor": { href: "/tools/tdee-calculator", label: "TDEE calculator" },
  "calorie-deficit": { href: "/tools/calorie-deficit-calculator", label: "Deficit calculator" },
  "maintenance-calories": { href: "/calorie-calculator", label: "Calorie calculator" },
  protein: { href: "/tools/protein-calculator", label: "Protein calculator" },
};

export default function GlossaryPage() {
  const terms = getGlossary();
  const guides = new Map(getPostsBySlug([...new Set(Object.values(TERM_GUIDES))]).map((p) => [p.slug, p]));
  const letters = [...new Set(terms.map((t) => t.term[0].toUpperCase()))];
  const ld = {
    "@context": "https://schema.org",
    "@type": "DefinedTermSet",
    name: "Point & Eat nutrition glossary",
    url: `${SITE_URL}/glossary`,
    hasDefinedTerm: terms.map((t) => ({ "@type": "DefinedTerm", name: t.term, description: t.body.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"), url: `${SITE_URL}/glossary#${t.id}` })),
  };
  return (
    <>
      <JsonLd data={ld} />
      <PageHero eyebrow="Glossary" title="Nutrition terms, in plain language." lead={`${terms.length} terms you'll run into when you track food, from AMDR to water weight.`} />
      <section className="py-10 sm:py-14">
        <Container className="max-w-3xl">
          <nav aria-label="Jump to letter" className="-mx-2 flex lg:sticky lg:top-16 lg:z-10 flex-wrap gap-1 bg-white/90 px-2 py-3 backdrop-blur">
            {letters.map((l) => (
              <a key={l} href={`#letter-${l}`} className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#eef4fe] text-[14px] font-bold text-[#0a1b4d] hover:bg-[#0066f5] hover:text-white">
                {l}
              </a>
            ))}
          </nav>
          <dl className="mt-6">
            {letters.map((l) => (
              <div key={l} id={`letter-${l}`} className="scroll-mt-32">
                <p className="font-display mt-10 border-b border-[#e2e8f2] pb-2 text-3xl font-bold text-[#0066f5]">{l}</p>
                {terms
                  .filter((t) => t.term[0].toUpperCase() === l)
                  .map((t) => (
                    <div key={t.id} id={t.id} className="scroll-mt-32 py-5">
                      <dt className="text-xl font-bold text-[#0a1b4d]">{t.term}</dt>
                      <dd className="mt-1">
                        <Markdown>{t.body}</Markdown>
                        {(guides.get(TERM_GUIDES[t.id]) || TERM_TOOLS[t.id]) && (
                          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[14px] font-semibold">
                            {guides.get(TERM_GUIDES[t.id]) && (
                              <Link href={`/blog/${TERM_GUIDES[t.id]}`} className="text-[#0066f5] hover:underline">
                                Guide: {guides.get(TERM_GUIDES[t.id])!.title} →
                              </Link>
                            )}
                            {TERM_TOOLS[t.id] && (
                              <Link href={TERM_TOOLS[t.id].href} className="text-[#0066f5] hover:underline">
                                {TERM_TOOLS[t.id].label} →
                              </Link>
                            )}
                          </p>
                        )}
                      </dd>
                    </div>
                  ))}
              </div>
            ))}
          </dl>
        </Container>
      </section>
      <CtaBand title="Less jargon. More eating." body="Point your camera at your plate. Point & Eat does the math." />
    </>
  );
}
