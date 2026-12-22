import { NATIVE } from "@/lib/native/flag";
import Image from "next/image";
import { InstallSteps } from "@/components/home/install-card";
import { Card, ListRow, PageHeader, Section } from "@/components/ui/primitives";
import { ODBL_URL, OFF_URL } from "@/lib/nutrition/off";
import pkg from "../../../../../package.json";

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Help & about" back="/profile" />
      <div className="space-y-5 px-4 pb-6">
        {!NATIVE && (
          <Section title="Install Point & Eat on iPhone">
            <Card className="p-4">
              <InstallSteps />
            </Card>
          </Section>
        )}
        <Card className="overflow-hidden">
          <ListRow href="/profile/how-we-calculate" title="How we calculate" subtitle="Formulas, sources and limits" />
        </Card>
        <Section title="How food scanning works">
          <Card className="space-y-2 p-4 text-sm text-fg-muted">
            <p>Your photo is resized and stripped of location data on your phone, then an AI model identifies foods and estimates portions. Where a confident match exists, Point & Eat replaces AI numbers with USDA reference data scaled to the estimated weight.</p>
            <p>Totals are always calculated by Point & Eat from the ingredient list — so editing one ingredient or changing the portion instantly updates everything without another AI request.</p>
          </Card>
        </Section>
        <Section title="Understanding estimates">
          <Card className="space-y-2 p-4 text-sm text-fg-muted">
            <p>A photo can&apos;t tell exactly how much a food weighs or how much oil was used. Treat AI values as good estimates. Use <b className="text-fg">Fix Results</b> to correct anything, or scan the nutrition label for packaged foods.</p>
            <p>Sources are labeled: AI estimate, USDA reference, Nutrition label, Product database, or Entered by you. Blank values mean “unknown” and are never counted as zero.</p>
            <p>Point & Eat provides general wellness information, not medical advice.</p>
          </Card>
        </Section>
        <Section title="Data sources">
          <Card className="space-y-1 p-4 text-sm text-fg-muted">
            <p>USDA FoodData Central — U.S. Department of Agriculture, Agricultural Research Service (public domain).</p>
            <p>
              <a href={OFF_URL} target="_blank" rel="noopener noreferrer" className="underline">Open Food Facts</a> — product data © Open Food Facts contributors, available under the{" "}
              <a href={ODBL_URL} target="_blank" rel="noopener noreferrer" className="underline">Open Database License (ODbL)</a>.
            </p>
          </Card>
        </Section>
        <div className="flex flex-col items-center gap-2 pt-4 text-center text-xs text-fg-subtle">
          <Image src="/icons/mark.svg" alt="" width={36} height={36} />
          <span>Point & Eat v{pkg.version}</span>
          <span>Point. Snap. Eat.</span>
        </div>
      </div>
    </div>
  );
}
