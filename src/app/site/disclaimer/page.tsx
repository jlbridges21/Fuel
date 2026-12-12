import { LegalPage, legalMeta } from "@/components/site/legal-page";

export const metadata = legalMeta("disclaimer");

export default function Page() {
  return <LegalPage doc="disclaimer" />;
}
