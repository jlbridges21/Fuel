import { Markdown } from "@/components/site/markdown";
import { Container, CtaBand, JsonLd, PageHero } from "@/components/site/ui";
import { SITE_URL } from "@/lib/site/config";
import { getGlossary } from "@/lib/site/content";
import { pageMeta } from "@/lib/site/seo";

export const metadata = pageMeta({
  title: "Nutrition glossary: calories, macros and diet terms explained",
  description: "Plain-language definitions of nutrition and diet terms: TDEE, BMR, macros, calorie deficit, bulking, cutting, NEAT, glycogen, fiber and more.",
  path: "/glossary",
});

export default function GlossaryPage() {
  const terms = getGlossary();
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
