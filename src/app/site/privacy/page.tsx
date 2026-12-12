import { LegalPage, legalMeta } from "@/components/site/legal-page";

export const metadata = legalMeta("privacy");

export default function Page() {
  return <LegalPage doc="privacy" />;
}
