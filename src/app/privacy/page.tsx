import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { PageBack } from "@/components/native/page-back";
import { Markdown } from "@/components/site/markdown";
import { NATIVE } from "@/lib/native/flag";
import { legalVersion } from "@/lib/site/config";
import { getLegal } from "@/lib/site/content";

export const metadata: Metadata = { title: "Privacy Policy" };

/**
 * The privacy policy inside the app (no sign-in needed). Same text as
 * pointandeat.com/privacy, from src/content/legal/privacy.md, so they can't differ.
 * Strava's API Policy (§2.1, §7.2, §7.3) requires the disclosures in sections 5, 7 and 8.
 */
export default function PrivacyPolicyPage() {
  const body = getLegal("privacy").replace(/^\*\*Point & Eat [^*]+\.\*\*[^\n]*\n/m, "");
  return (
    <div className={NATIVE ? "pb-safe min-h-dvh bg-bg text-fg" : "pt-safe pb-safe min-h-dvh bg-white px-5 text-[#0a1b4d]"}>
      <PageBack title="Privacy Policy" />
      <article className={NATIVE ? "mx-auto max-w-2xl px-5 pb-10" : "mx-auto max-w-2xl py-10"}>
        {!NATIVE && (
          <>
            <Link href="/" className="inline-flex items-center gap-2 py-1 font-extrabold">
              <Image src="/icons/mark.svg" alt="" width={28} height={28} /> Point &amp; Eat
            </Link>
            <h1 className="font-display mt-3 text-3xl font-extrabold">Privacy Policy</h1>
          </>
        )}
        <p className={NATIVE ? "mb-6 text-sm text-fg-muted" : "mb-6 mt-2 text-sm text-[#4a5878]"}>
          Effective {legalVersion("privacy").effectiveDate} · Version {legalVersion("privacy").version}
        </p>
        <Markdown>{body}</Markdown>
      </article>
    </div>
  );
}
