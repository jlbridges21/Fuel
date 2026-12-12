import { LegalPage, legalMeta } from "@/components/site/legal-page";

export const metadata = legalMeta("consumer-health-data-privacy");

export default function Page() {
  return <LegalPage doc="consumer-health-data-privacy" />;
}
