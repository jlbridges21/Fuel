import type { Metadata } from "next";
import { readToken } from "@/lib/ops/messaging/tokens";
import { BrandedCard } from "../unsubscribe/branded";
import { CancelSurveyForm } from "./survey-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Why did you cancel?", robots: { index: false, follow: false } };

export default async function CancelSurveyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t : "";
  if (!readToken(t, "c")) {
    return (
      <BrandedCard title="This link doesn't work">
        <p>The survey link is invalid. You can always reply to our email instead. We read every message.</p>
      </BrandedCard>
    );
  }
  return (
    <BrandedCard title="Why did you cancel?">
      <p>One question, about ten seconds. Your answer goes straight to the people who build Point &amp; Eat.</p>
      <CancelSurveyForm token={t} />
    </BrandedCard>
  );
}
