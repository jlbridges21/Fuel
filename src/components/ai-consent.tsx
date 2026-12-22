"use client";
import { Barcode, Camera, Mic, PenLine, Search, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, Card, PageHeader, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useAiConsent, useConsentSheet } from "@/lib/client/ai-consent";
import { errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";

/**
 * What is sent, to whom and why. When this changes in substance, raise
 * AI_CONSENT_VERSION so everyone is asked again, and update the privacy policy.
 */
export function AiConsentText() {
  return (
    <div className="space-y-3 text-sm text-fg-muted">
      <p>Point &amp; Eat uses AI from two outside companies to estimate food and answer questions. If you allow it, what you choose to submit is sent to them only when you use an AI feature.</p>
      <Card className="space-y-2 p-4">
        <div className="flex items-center gap-2 font-semibold text-fg">
          <Camera className="h-4 w-4 text-primary" /> Anthropic
        </div>
        <ul className="list-disc space-y-1 pl-5">
          <li>Photos of meals and nutrition labels, and workout screenshots you choose</li>
          <li>Meal descriptions, corrections, and food preferences you&apos;ve saved</li>
          <li>Coach questions, with your goals and recent food, activity and weight totals</li>
          <li>Weekly totals, to write your weekly summary</li>
        </ul>
        <p>Why: to recognize food, estimate nutrition, and reply to you.</p>
      </Card>
      <Card className="space-y-2 p-4">
        <div className="flex items-center gap-2 font-semibold text-fg">
          <Mic className="h-4 w-4 text-primary" /> OpenAI
        </div>
        <ul className="list-disc space-y-1 pl-5">
          <li>Voice recordings, when you describe food by speaking</li>
          <li>The same items listed above, if we use OpenAI for one of those features</li>
        </ul>
        <p>Why: to turn speech into text, and to estimate nutrition.</p>
      </Card>
      <p>We don&apos;t send them your name, email address, password or progress photos. Location data is removed from photos first.</p>
      <p>
        You can change this any time in Profile → Privacy &amp; data. Read the{" "}
        <Link href="/privacy" className="font-semibold text-primary underline">
          privacy policy
        </Link>
        .
      </p>
    </div>
  );
}

function Choice({ onDone }: { onDone: (granted: boolean) => void }) {
  const { save } = useAiConsent();
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const choose = async (granted: boolean) => {
    setBusy(granted ? "yes" : "no");
    try {
      await save(granted);
      onDone(granted);
    } catch (e) {
      // Declining always works, even offline: nothing is sent without a saved yes.
      if (granted) toast.error(errorMessage(e));
      else onDone(false);
    }
    setBusy(null);
  };
  return (
    <div className="space-y-2">
      <Button size="lg" className="w-full" loading={busy === "yes"} disabled={busy !== null} onClick={() => choose(true)}>
        Allow
      </Button>
      <Button size="lg" variant="secondary" className="w-full" loading={busy === "no"} disabled={busy !== null} onClick={() => choose(false)}>
        Not now
      </Button>
    </div>
  );
}

const OTHER_WAYS = [
  { href: "/log/search", label: "Search foods", icon: Search },
  { href: "/log/barcode", label: "Scan a barcode", icon: Barcode },
  { href: "/log/favorites", label: "Favorites", icon: Star },
  { href: "/log/manual", label: "Enter it yourself", icon: PenLine },
];

/** Wraps a page that only works with AI. Shows the permission screen until it's allowed. */
export function AiGate({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const [declined, setDeclined] = useState(false);
  if (!me.data) return <Skeleton className="m-4 h-64" />;
  if (me.data.ai.consent === "granted") return children;
  if (declined)
    return (
      <div className="mx-auto max-w-xl">
        <PageHeader title="Log without AI" back="/" />
        <div className="space-y-3 px-4">
          <p className="text-sm text-fg-muted">AI is off. Everything else works:</p>
          <Card className="divide-y divide-line overflow-hidden">
            {OTHER_WAYS.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} replace className="flex items-center gap-3 px-4 py-4 font-medium">
                <Icon className="h-5 w-5 text-primary" /> {label}
              </Link>
            ))}
          </Card>
          <Button variant="secondary" className="w-full" onClick={() => router.replace("/")}>
            Back to Home
          </Button>
        </div>
      </div>
    );
  return (
    <div className="mx-auto max-w-xl" data-testid="ai-consent">
      <PageHeader title="Allow AI features?" back />
      <div className="space-y-4 px-4 pb-8">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">
          <Sparkles className="h-7 w-7" />
        </span>
        <AiConsentText />
        <Choice onDone={(granted) => setDeclined(!granted)} />
      </div>
    </div>
  );
}

/** Mounted once in the app shell, for AI actions inside other pages. */
export function AiConsentSheet() {
  const { open, answer } = useConsentSheet();
  return (
    <Sheet open={open} onOpenChange={(v) => !v && answer(false)} title="Allow AI features?">
      <div className="space-y-4" data-testid="ai-consent">
        <AiConsentText />
        <Choice onDone={answer} />
      </div>
    </Sheet>
  );
}
