import { LegalPage, legalMeta } from "@/components/site/legal-page";

export const metadata = legalMeta("terms");

export default function Page() {
  return <LegalPage doc="terms" />;
}
