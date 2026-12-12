import { LegalPage, legalMeta } from "@/components/site/legal-page";

export const metadata = legalMeta("subscription-terms");

export default function Page() {
  return <LegalPage doc="subscription-terms" />;
}
