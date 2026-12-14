import type { Metadata } from "next";
import { getMarketingOptIn } from "@/lib/ops/messaging/preferences";
import { readToken } from "@/lib/ops/messaging/tokens";
import { createAdminClient } from "@/lib/supabase/server";
import { BrandedCard } from "./branded";
import { UnsubscribeForm } from "./unsubscribe-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Email preferences", robots: { index: false, follow: false } };

/** j***@example.com */
function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "your email";
  return `${user.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(user.length - 1, 6)))}@${domain}`;
}

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t : "";
  const payload = readToken(t, "u");
  let email: string | null = null;
  let subscribed = true;
  if (payload) {
    const { data } = await createAdminClient().from("profiles").select("email").eq("id", payload.u).maybeSingle();
    email = (data?.email as string | undefined) ?? null;
    if (email) subscribed = await getMarketingOptIn(payload.u);
  }
  if (!payload || !email) {
    return (
      <BrandedCard title="This link doesn't work">
        <p>The unsubscribe link is invalid or the account no longer exists. Open the most recent email from us and use its link, or reply to that email and we&apos;ll take care of it.</p>
      </BrandedCard>
    );
  }
  return (
    <BrandedCard title="Email preferences">
      <UnsubscribeForm token={t} email={maskEmail(email)} initialSubscribed={subscribed} />
    </BrandedCard>
  );
}
