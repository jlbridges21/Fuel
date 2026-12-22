import { HowWeCalculate } from "@/components/how-we-calculate";
import { PageHeader } from "@/components/ui/primitives";

export default function HowWeCalculatePage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="How we calculate" back />
      <div className="px-4 pb-8">
        <HowWeCalculate />
      </div>
    </div>
  );
}
