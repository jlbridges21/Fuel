"use client";
import { AiConsentText } from "@/components/ai-consent";
import { Sheet } from "@/components/ui/sheet";
import { useAiConsent } from "@/lib/client/ai-consent";
import { NATIVE } from "@/lib/native/flag";
import { exportCsv } from "@/lib/native/share";
import { Download, MessageSquareX, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, PageHeader, Section, Select, Switch } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { addDaysIso, todayIn } from "@/lib/dates";

const TYPES = [
  ["food_log", "Food log (meals & totals)"],
  ["ingredients", "Ingredients"],
  ["daily_totals", "Daily nutrition totals"],
  ["weight", "Weight history"],
  ["measurements", "Body measurements"],
  ["water", "Water history"],
  ["exercise", "Exercise history"],
  ["targets", "Nutrition targets"],
] as const;

export default function PrivacyPage() {
  const me = useMe();
  const tz = me.data?.profile.timezone ?? "UTC";
  const [exporting, setExporting] = useState(false);
  const [type, setType] = useState<string>("food_log");
  const [from, setFrom] = useState(addDaysIso(todayIn(tz), -90));
  const [to, setTo] = useState(todayIn(tz));

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Privacy & data" back="/profile" />
      <div className="space-y-5 px-4">
        <p className="text-sm text-fg-muted">
          How Point & Eat handles your data is explained in the{" "}
          <Link href="/privacy" className="font-semibold text-primary underline">
            privacy policy
          </Link>
          .
        </p>
        <AiPermission />
        <Section title="Export your data">
          <Card className="space-y-3 p-4">
            <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Data to export">
              {TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" htmlFor="ex-from">
                <Input id="ex-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="To" htmlFor="ex-to">
                <Input id="ex-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
            <Button
              className="w-full"
              loading={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await exportCsv(`/api/export?type=${type}&from=${from}&to=${to}`, `${type}.csv`);
                } catch (e) {
                  toast.error(errorMessage(e));
                }
                setExporting(false);
              }}
            >
              <Download className="h-5 w-5" /> {NATIVE ? "Export CSV" : "Download CSV"}
            </Button>
          </Card>
        </Section>

        <Section title="Stored data">
          <Card className="space-y-3 p-4 text-sm text-fg-muted">
            <p>
              <b className="text-fg">Meal photos</b> are stored privately and automatically deleted after 90 days. Your meals and nutrition history are kept. You can delete any meal&apos;s photo from the meal&apos;s ••• menu.
            </p>
            <p>
              <b className="text-fg">Progress photos</b> are private, never analyzed by AI, and kept until you delete them on the{" "}
              <Link href="/progress" className="font-semibold text-primary">
                Progress → Weight
              </Link>{" "}
              tab.
            </p>
          </Card>
          <Button
            variant="outline"
            className="w-full"
            onClick={async () => {
              if (!confirm("Delete all coach conversations? This can't be undone.")) return;
              try {
                await api("/api/coach", { method: "DELETE" });
                toast.success("Coach history cleared");
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            <MessageSquareX className="h-5 w-5" /> Clear coach history
          </Button>
        </Section>

        <Section title="How your data is used">
          <Card className="space-y-2 p-4 text-sm text-fg-muted">
            <p>AI features send only what you submit to Anthropic or OpenAI, and only with your permission above. Voice recordings are transcribed and not stored by Point &amp; Eat.</p>
            <p>Food searches use USDA FoodData Central; barcode lookups use Open Food Facts. They receive the search or barcode, not who you are.</p>
            <p>Our team can see account details and AI usage and cost records. The admin tools don&apos;t show your meals, photos or conversations.</p>
          </Card>
        </Section>

        <Link href="/profile/account" className="flex items-center justify-center gap-2 py-2 text-sm font-semibold text-danger">
          <Trash2 className="h-4 w-4" /> Delete account and all data
        </Link>
      </div>
    </div>
  );
}

function AiPermission() {
  const { state, save } = useAiConsent();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = state === "granted";
  const set = async (granted: boolean) => {
    setBusy(true);
    try {
      await save(granted);
      setOpen(false);
      toast.success(granted ? "AI features are on" : "AI features are off");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <Section title="AI permission">
      <Card className="space-y-2 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-medium">Use AI features</div>
            <div className="text-xs text-fg-muted">Sends what you submit to Anthropic or OpenAI</div>
          </div>
          <Switch checked={on} disabled={busy || !state} onChange={(v) => (v ? setOpen(true) : void set(false))} label="Use AI features" />
        </div>
        <p className="text-sm text-fg-muted">{on ? "Turning this off stops photo scanning, descriptions, voice, corrections, the coach and AI weekly summaries right away." : "Off. Search, barcode, favorites and manual logging all still work."}</p>
        <button onClick={() => setOpen(true)} className="text-sm font-semibold text-primary">
          What is sent, and why
        </button>
      </Card>
      <Sheet open={open} onOpenChange={setOpen} title={on ? "AI features" : "Allow AI features?"}>
        <div className="space-y-4">
          <AiConsentText />
          {on ? (
            <Button variant="secondary" size="lg" className="w-full" onClick={() => setOpen(false)}>
              Done
            </Button>
          ) : (
            <div className="space-y-2">
              <Button size="lg" className="w-full" loading={busy} onClick={() => set(true)}>
                Allow
              </Button>
              <Button variant="secondary" size="lg" className="w-full" onClick={() => setOpen(false)}>
                Not now
              </Button>
            </div>
          )}
        </div>
      </Sheet>
    </Section>
  );
}
