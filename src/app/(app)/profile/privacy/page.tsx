"use client";
import { Download, MessageSquareX, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, PageHeader, Section, Select } from "@/components/ui/primitives";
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
  const [type, setType] = useState<string>("food_log");
  const [from, setFrom] = useState(addDaysIso(todayIn(tz), -90));
  const [to, setTo] = useState(todayIn(tz));

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Privacy & data" back="/profile" />
      <div className="space-y-5 px-4">
        <p className="text-sm text-fg-muted">
          How Point & Eat handles your data is explained in the{" "}
          <a href="/privacy" className="font-semibold text-primary underline">
            privacy policy
          </a>
          .
        </p>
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
            <a href={`/api/export?type=${type}&from=${from}&to=${to}`} className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-primary font-semibold text-white" download>
              <Download className="h-5 w-5" /> Download CSV
            </a>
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
                Progress → Body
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
            <p>Food photos, meal descriptions, voice transcriptions, label photos, relevant food-memory notes, and summaries of your nutrition (for the coach) are sent to an external AI provider (Anthropic or OpenAI, as configured by the administrator) to generate estimates. Point & Eat never sends your password, progress photos, or other people&apos;s data.</p>
            <p>Voice recordings are transcribed and not stored. Food searches use USDA FoodData Central; barcode lookups use Open Food Facts.</p>
            <p>The administrator can see account details and AI usage/cost metadata, but not your meals, photos or conversations through the app.</p>
            <p>Provider data-retention terms are set by each provider; review their policies if that matters to you.</p>
          </Card>
        </Section>

        <Link href="/profile/account" className="flex items-center justify-center gap-2 py-2 text-sm font-semibold text-danger">
          <Trash2 className="h-4 w-4" /> Delete account and all data
        </Link>
      </div>
    </div>
  );
}
