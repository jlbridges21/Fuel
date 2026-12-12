import Link from "next/link";
import { Markdown } from "@/components/site/markdown";
import { Container } from "@/components/site/ui";
import { APP_URL, LEGAL } from "@/lib/site/config";
import { getLegal } from "@/lib/site/content";
import { pageMeta } from "@/lib/site/seo";

export const LEGAL_DOCS = {
  privacy: { title: "Privacy Policy", description: "How Point & Eat collects, uses, shares and protects your information, and the choices you have." },
  "consumer-health-data-privacy": { title: "Consumer Health Data Privacy Policy", description: "How Point & Eat handles consumer health data, including for Washington residents under the My Health My Data Act." },
  terms: { title: "Terms of Service", description: "The terms for using the Point & Eat app, website and related services." },
  "subscription-terms": { title: "Subscription and Referral Program Terms", description: "Point & Eat plans, the free trial, billing and cancellation through Apple, and the referral program rules." },
  disclaimer: { title: "Health and Calorie Disclaimer", description: "Point & Eat gives estimates, not medical advice. Read how to use calorie and nutrient estimates safely." },
} as const;
export type LegalDoc = keyof typeof LEGAL_DOCS;

export function legalMeta(doc: LegalDoc) {
  // Drafts stay out of search results until an attorney signs off (LEGAL.status = "final").
  return pageMeta({ title: LEGAL_DOCS[doc].title, description: LEGAL_DOCS[doc].description, path: `/${doc}`, image: "/og/legal.png", noindex: LEGAL.status !== "final" });
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const draft = LEGAL.status !== "final";
  const body = getLegal(doc).replace(/^\*\*Point & Eat [^*]+\.\*\*[^\n]*\n/m, "");
  return (
    <article className="py-12 sm:py-16">
      <Container className="max-w-3xl">
        <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#0066f5]">Legal</p>
        <h1 className="font-display mt-3 text-4xl font-extrabold sm:text-5xl">{LEGAL_DOCS[doc].title}</h1>
        <p className="mt-3 text-[15px] text-[#4a5878]">
          Effective {LEGAL.effectiveDate} · Version {LEGAL.version}
        </p>
        {draft && (
          <div className="mt-6 rounded-2xl border border-[#f5d77a] bg-[#fff8e6] px-5 py-4 text-[15px] leading-relaxed text-[#5c4400]" role="note">
            <strong>Draft for attorney review.</strong> This document is not yet in effect. Highlighted text is still to be completed. The privacy policy for the current early-access app is{" "}
            <a href={`${APP_URL}/privacy`} className="font-semibold underline underline-offset-2">
              here
            </a>
            .
          </div>
        )}
        <div className="mt-10">
          <Markdown highlightPlaceholders={draft}>{body}</Markdown>
        </div>
        <nav className="mt-16 border-t border-[#e2e8f2] pt-8" aria-label="Legal documents">
          <p className="text-sm font-semibold text-[#0a1b4d]">Other legal documents</p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
            {(Object.keys(LEGAL_DOCS) as LegalDoc[])
              .filter((d) => d !== doc)
              .map((d) => (
                <li key={d}>
                  <Link href={`/${d}`} className="text-[#0066f5] hover:underline">
                    {LEGAL_DOCS[d].title}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      </Container>
    </article>
  );
}
