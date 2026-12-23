"use client";
import { AlertCircle, CloudOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { MealThumb } from "@/components/meal/meal-thumb";
import { Button, Card, cn, Spinner, Textarea } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { useAiConsent } from "@/lib/client/ai-consent";
import { api, errorMessage, haptic } from "@/lib/client/api";
import { useMe, useRefreshNutrition } from "@/lib/client/hooks";
import { openPaywall } from "@/lib/client/paywall";
import { formatTime } from "@/lib/dates";
import { NATIVE } from "@/lib/native/flag";
import { useNativePush } from "@/lib/native/push";
import { native } from "@/lib/native/native";
import { mergeScans, openCamera, scanState, setScans, useScanState, withServer, type ScanCardData } from "@/lib/native/scans";
import type { ScanView } from "@/lib/scan-types";

const fileUrl = (f: string) => (globalThis as { Capacitor?: { convertFileSrc?: (p: string) => string } }).Capacitor?.convertFileSrc?.(f) ?? f;

/** Everything still on its way or needing an answer, for one day. */
export function useScanCards(day: ScanView[] | undefined, date: string): ScanCardData[] {
  const { local, server } = useScanState();
  return useMemo(() => mergeScans(local.filter((l) => l.local_date === date), withServer(day ?? [], server).concat(Object.values(server).filter((s) => s.local_date === date && local.some((l) => l.id === s.id) && !day?.some((d) => d.id === s.id))), fileUrl).filter((s) => s.status !== "done" || s.local), [day, date, local, server]);
}

type Step = "plans" | "describe" | "retry" | "retake" | "allow" | "other" | "confirm";
/** What each outcome says, and the one or two things worth doing about it. */
export function scanCopy(s: Pick<ScanCardData, "status" | "code" | "message" | "kind" | "trying">, online: boolean, plan: { sells: boolean; canScan: boolean } = { sells: false, canScan: false }): { title: string; body: string; steps: Step[]; busy?: boolean } {
  const label = s.kind === "label";
  if (s.status === "waiting") {
    if (!online) return { title: "Waiting for a connection", body: label ? "We'll read this label as soon as you're back online." : "Saved. We'll log this as soon as you're back online.", steps: label ? [] : ["describe"] };
    if (s.trying > 1) return { title: "Still trying to send", body: "The connection is weak. We'll keep trying.", steps: label ? ["retry"] : ["retry", "describe"] };
    return { title: "Sending…", body: "You can keep using the app.", steps: [], busy: true };
  }
  if (s.status === "queued" || s.status === "processing" || s.status === "done") return { title: label ? "Reading label…" : "Analyzing…", body: s.kind === "text" ? "Working out the nutrition." : "You can keep using the app or scan something else.", steps: [], busy: true };
  if (s.status === "review") return { title: "Label ready", body: "How much did you have?", steps: ["confirm"] };
  if (s.status === "no_food")
    return label || s.code === "no_label"
      ? { title: "No nutrition label found", body: "Get closer so the label fills the frame, in good light.", steps: ["retake", "other"] }
      : { title: "No food found", body: s.message ?? "We couldn't see any food in this photo.", steps: ["describe", "retake"] };
  switch (s.code) {
    case "ai_consent":
      return { title: "Allow AI to scan this", body: "Your photo hasn't been analyzed. AI needs your permission first.", steps: ["allow", "other"] };
    case "ai_trial_ended":
      if (plan.canScan) return { title: "Ready when you are", body: "You have scans again. This one hasn't been analyzed yet.", steps: ["retry"] };
      if (plan.sells) return { title: "You've used your free scans", body: "Pick a plan to analyze this, or log it another way for free.", steps: ["plans", "other"] };
      return { title: "You've used your free scans", body: "Search, barcodes and favorites are still free.", steps: ["other"] };
    case "ai_budget":
      return { title: "Monthly AI limit reached", body: s.message ?? "Search, barcodes and favorites still work.", steps: ["other"] };
    case "ai_disabled":
      return { title: "Scanning is turned off right now", body: "Search, barcodes and favorites still work.", steps: ["other", "retry"] };
    case "bad_photo":
      return { title: "This photo couldn't be read", body: "Take it again, or describe what you ate.", steps: ["retake", "describe"] };
    default:
      return { title: "That scan didn't work", body: `${s.message ?? "Something went wrong on our side."} It didn't use up a scan.`, steps: label ? ["retry", "retake"] : ["retry", "describe"] };
  }
}

export function ScanCards({ cards, timeZone, onLog }: { cards: ScanCardData[]; timeZone: string; onLog: () => void }) {
  const router = useRouter();
  const me = useMe();
  const { online } = useScanState();
  const refresh = useRefreshNutrition();
  const consent = useAiConsent();
  const [describing, setDescribing] = useState<ScanCardData | null>(null);
  const [text, setText] = useState("");
  const userId = me.data?.profile.id;
  // iOS keeps trying a stalled upload by itself without saying so, so go by the clock.
  const sending = cards.filter((s) => s.status === "waiting").map((s) => s.id).join();
  const [stalled, setStalled] = useState("");
  useEffect(() => {
    if (!sending) return;
    const t = setTimeout(() => setStalled(sending), 25_000);
    return () => clearTimeout(t);
  }, [sending]);
  const left = me.data?.plan?.remaining;
  const canScan = left === null || (left ?? 0) > 0;
  if (!cards.length || !userId) return null;

  const show = (s: ScanView | null) => s && setScans((st) => ({ server: { ...st.server, [s.id]: s } }));
  const act = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const onPhone = (s: ScanCardData) => s.local && !scanState().server[s.id];
  const patch = async (s: ScanCardData, json: Record<string, unknown>) => {
    const before = scanState().server[s.id];
    // Straight back to work on screen; the server confirms.
    if (json.action !== "dismiss") setScans((st) => ({ server: { ...st.server, [s.id]: { ...toView(s), status: "queued", code: null, message: null } } }));
    try {
      const r = await api<{ scan: ScanView }>(`/api/scans/${s.id}`, { method: "PATCH", json });
      show(r.scan);
      refresh();
    } catch (e) {
      setScans((st) => ({ server: before ? { ...st.server, [s.id]: before } : without(st.server, s.id) }));
      throw e;
    }
  };
  const retry = (s: ScanCardData) => act(async () => (onPhone(s) ? (await native()).Scans.retry({ userId, id: s.id }) : patch(s, { action: "retry" })));
  const remove = (s: ScanCardData) =>
    act(async () => {
      haptic("light");
      const before = scanState();
      setScans({ local: before.local.filter((l) => l.id !== s.id), server: { ...before.server, [s.id]: { ...toView(s), status: "canceled" } } });
      try {
        // The phone's queue keeps trying to withdraw it, even without a connection.
        if (NATIVE && s.local) await (await native()).Scans.cancel({ userId, id: s.id });
        else await api(`/api/scans/${s.id}`, { method: "DELETE" });
        refresh();
      } catch (e) {
        setScans({ local: before.local, server: before.server });
        throw e;
      }
    });
  const step: Record<Step, { label: string; run: (s: ScanCardData) => void }> = {
    plans: { label: "See plans", run: () => openPaywall("scan") },
    describe: { label: "Describe it", run: (s) => (setText(s.description ?? ""), setDescribing(s)) },
    retry: { label: "Try again", run: (s) => void retry(s) },
    retake: { label: "New photo", run: (s) => (void remove(s), NATIVE ? void openCamera({ mode: s.kind === "label" ? "label" : "food" }) : router.push(s.kind === "label" ? "/log/label" : "/log/scan")) },
    allow: { label: "Review & allow", run: (s) => void consent.ensure().then((ok) => (ok ? retry(s) : undefined)) },
    other: { label: "Log another way", run: () => onLog() },
    confirm: { label: "Enter amount", run: (s) => router.push(`/log/label?scan=${s.id}`) },
  };

  return (
    <div className="scroll-mb-32 space-y-2.5" data-testid="scan-cards">
      {cards.map((s) => {
        const c = scanCopy(s.status === "waiting" && stalled.includes(s.id) ? { ...s, trying: Math.max(s.trying, 2) } : s, online, { sells: NATIVE, canScan });
        const problem = !c.busy && s.status !== "waiting" && s.status !== "review";
        return (
          <Card key={s.id} className="fade-up scroll-mb-32 p-2.5" data-testid="scan-card" data-status={s.status}>
            <div className="flex items-start gap-3">
              <div className="relative overflow-hidden rounded-2xl">
                <MealThumb url={s.photo} size={64} />
                {c.busy && s.photo && <span className="scan-sweep absolute inset-0" aria-hidden />}
              </div>
              <div className="min-w-0 flex-1 py-0.5" role="status">
                <div className="flex items-center gap-1.5 text-[15px] font-semibold">
                  {c.busy ? <Spinner className="h-4 w-4 shrink-0" /> : s.status === "waiting" ? <CloudOff className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden /> : problem ? <AlertCircle className="h-4 w-4 shrink-0 text-warning" aria-hidden /> : null}
                  <span>{c.title}</span>
                </div>
                <p className="mt-0.5 text-[13px] text-fg-muted">
                  <span className="tabular">{formatTime(s.captured_at, timeZone)}</span> · {c.body}
                </p>
                {s.description && <p className="mt-0.5 line-clamp-1 text-[13px] text-fg-subtle">“{s.description}”</p>}
              </div>
              <button onClick={() => void remove(s)} className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-subtle active:bg-muted" aria-label={c.busy || s.status === "waiting" ? "Cancel this scan" : "Dismiss this scan"}>
                <X className="h-5 w-5" />
              </button>
            </div>
            {c.steps.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {c.steps.map((k, i) => (
                  <Button key={k} variant={i === 0 ? "primary" : "secondary"} className="h-11 min-w-fit flex-1 whitespace-nowrap px-3 text-sm" onClick={() => step[k].run(s)}>
                    {step[k].label}
                  </Button>
                ))}
              </div>
            )}
          </Card>
        );
      })}
      {NATIVE && cards.some((s) => s.status === "queued" || s.status === "processing" || s.status === "waiting") && <NotifyOffer />}

      <Sheet open={Boolean(describing)} onOpenChange={(o) => !o && setDescribing(null)} title="What did you eat?" description="We'll use your words instead of the photo.">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const s = describing!;
            const words = text.trim();
            if (words.length < 2) return;
            setDescribing(null);
            void act(async () => (onPhone(s) ? (await native()).Scans.describe({ userId, id: s.id, text: words }) : patch(s, { action: "describe", description: words })));
          }}
        >
          <Textarea autoFocus rows={3} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Two scrambled eggs and a slice of toast with butter" aria-label="Describe your meal" />
          <Button type="submit" size="lg" className="w-full" disabled={text.trim().length < 2}>
            Log this
          </Button>
        </form>
      </Sheet>
    </div>
  );
}

const toView = (s: ScanCardData): ScanView => ({ id: s.id, kind: s.kind, status: s.status === "waiting" ? "queued" : s.status, local_date: s.local_date, captured_at: s.captured_at, description: s.description, photo_url: s.photo, code: s.code, message: s.message, questions: [], entry_id: null });
const without = (m: Record<string, ScanView>, id: string) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== id));

const OFFER_KEY = "pe-scan-notify-offer";
/** Offered while there's something to wait for, once. iOS is asked only after a yes. */
function NotifyOffer() {
  const push = useNativePush();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(OFFER_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (hidden || push.state !== "off") return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(OFFER_KEY, "1");
    } catch {
      /* ignore */
    }
  };
  return (
    <div className={cn("flex items-center gap-1 rounded-2xl bg-muted pl-3.5 text-[13px]")}>
      <span className="flex-1 py-2 text-fg-muted">Leaving the app? We can tell you when it&apos;s ready.</span>
      <button className="h-11 px-2 font-semibold text-primary dark:text-primary-bright" onClick={() => (hide(), void push.enable().catch((e) => toast.error(errorMessage(e))))}>
        Notify me
      </button>
      <button className="flex h-11 w-11 items-center justify-center text-fg-subtle" aria-label="No thanks" onClick={hide}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
