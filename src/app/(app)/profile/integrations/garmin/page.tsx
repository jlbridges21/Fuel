"use client";
import { NATIVE } from "@/lib/native/flag";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ExternalLink, KeyRound, Watch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, cn, Field, Input, Segmented } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";

const GARMIN_KEY_PAGE = "https://connect.garmin.com/app/settings/personalApiToken";

export default function GarminSetup() {
  const qc = useQueryClient();
  const [path, setPath] = useState<"choose" | "api" | "health">("choose");
  const [step, setStep] = useState(0);
  const [key, setKey] = useState("");
  const [expiry, setExpiry] = useState<"30" | "90" | "180" | "365">("365");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ records: number; warning?: string } | null>(null);

  const connect = async () => {
    setBusy(true);
    try {
      const expiresOn = new Date(Date.now() + Number(expiry) * 86_400_000).toISOString().slice(0, 10);
      const r = await api<{ records: number; warning?: string }>("/api/health/garmin/connect", { method: "POST", json: { apiKey: key.trim(), expiresOn } });
      setResult(r);
      setKey("");
      ["health-status", "day", "me"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="pt-safe mx-auto min-h-dvh max-w-md px-5 pb-10">
      <div className="flex h-14 items-center">
        {path === "choose" ? (
          <Link href="/profile/integrations" className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        ) : (
          <button onClick={() => (step > 0 && path === "api" && !result ? setStep(step - 1) : (setPath("choose"), setStep(0)))} className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
      </div>

      {path === "choose" && (
        <div className="fade-up space-y-4">
          <Watch className="h-10 w-10 text-[#007dc3]" />
          <h1 className="font-display text-2xl font-bold">Connect Garmin</h1>
          <p className="text-fg-muted">Point & Eat can import your daily active calories, resting calories, steps, workouts and weigh-ins.</p>
          <button onClick={() => setPath("api")} className="w-full rounded-2xl border border-primary bg-card p-4 text-left ring-4 ring-primary/10">
            <div className="font-semibold">Direct connection (recommended)</div>
            <div className="text-sm text-fg-muted">Uses Garmin&apos;s free official Personal API key. Syncs automatically.</div>
          </button>
          {!NATIVE && <button onClick={() => setPath("health")} className="w-full rounded-2xl border border-line bg-card p-4 text-left">
            <div className="font-semibold">Garmin Connect via Apple Health</div>
            <div className="text-sm text-fg-muted">If you&apos;d rather not create a key: Garmin shares to Apple Health, and Point & Eat reads it with a shortcut.</div>
          </button>}
          <p className="text-xs text-fg-subtle">Point & Eat never asks for your Garmin password.</p>
        </div>
      )}

      {path === "api" && !result && (
        <div className="fade-up space-y-4">
          <div className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-line")} />
            ))}
          </div>
          {step === 0 && (
            <>
              <h1 className="font-display text-2xl font-bold">Create your Garmin key</h1>
              <ol className="space-y-3 text-[15px]">
                {[
                  <>Tap the button below and sign in to Garmin Connect.</>,
                  <>Tap <b>Create Key</b>.</>,
                  <>Read and accept the terms.</>,
                  <>Choose an expiration — <b>1 year</b> is easiest.</>,
                  <>Tap <b>Create</b>, then <b>Copy</b> the key. (It&apos;s only shown once.)</>,
                ].map((x, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span>
                    <span>{x}</span>
                  </li>
                ))}
              </ol>
              <a href={GARMIN_KEY_PAGE} target="_blank" rel="noopener noreferrer" className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-4 font-semibold text-white">
                Open Garmin Connect <ExternalLink className="h-4 w-4" />
              </a>
              <Button size="lg" variant="secondary" className="w-full" onClick={() => setStep(1)}>
                I copied my key
              </Button>
            </>
          )}
          {step === 1 && (
            <>
              <h1 className="font-display text-2xl font-bold">Paste your key</h1>
              <p className="text-fg-muted">Point & Eat stores it encrypted on the server and only uses it to read your own data. You can disconnect anytime.</p>
              <Field label="Garmin Personal API key" htmlFor="gk">
                <Input id="gk" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Paste here" value={key} onChange={(e) => setKey(e.target.value)} />
              </Field>
              <Button variant="secondary" size="sm" onClick={async () => setKey((await navigator.clipboard.readText().catch(() => "")).trim())}>
                Paste from clipboard
              </Button>
              <Field label="Expiration you chose" hint="We'll remind you before it expires.">
                <Segmented size="sm" value={expiry} onChange={setExpiry} options={[{ value: "30", label: "30d" }, { value: "90", label: "90d" }, { value: "180", label: "180d" }, { value: "365", label: "1 yr" }]} />
              </Field>
              <Button size="lg" className="w-full" onClick={connect} loading={busy} disabled={key.trim().length < 10}>
                <KeyRound className="h-5 w-5" /> Connect & sync
              </Button>
              <p className="text-xs text-fg-subtle">Garmin&apos;s Personal API is meant for your own data. Each person should create their own key.</p>
            </>
          )}
        </div>
      )}

      {result && (
        <div className="fade-up flex flex-col items-center pt-8 text-center">
          <CheckCircle2 className="h-16 w-16 text-success" />
          <h1 className="font-display mt-4 text-2xl font-bold">Garmin Connect is connected!</h1>
          <p className="mt-2 text-fg-muted">{result.warning ?? `Imported ${result.records} days and records from the last 30 days.`}</p>
          <Link href="/profile/integrations" className="mt-8 w-full rounded-2xl bg-primary py-4 text-center font-semibold text-white">
            Done
          </Link>
        </div>
      )}

      {path === "health" && (
        <div className="fade-up space-y-4">
          <h1 className="font-display text-2xl font-bold">Garmin Connect via Apple Health</h1>
          <Card className="space-y-3 p-4 text-[15px]">
            {[
              <>Open the <b>Garmin Connect</b> app → <b>More</b> (☰) → <b>Settings</b> → <b>Connected Apps</b> → <b>Apple Health</b>.</>,
              <>Turn on sharing for <b>Active Energy</b>, <b>Resting Energy</b>, <b>Steps</b>, <b>Workouts</b> and <b>Weight</b>.</>,
              <>In the iPhone <b>Health</b> app: Browse → Activity → Active Energy → Data Sources & Access → Edit, and drag <b>Connect</b> to the top. Do the same for Steps.</>,
              <>Then set up Apple Health in Point & Eat (next button).</>,
            ].map((x, i) => (
              <div key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{i + 1}</span>
                <span>{x}</span>
              </div>
            ))}
          </Card>
          <p className="text-sm text-fg-muted">Putting Garmin first tells Apple Health to prefer your watch&apos;s numbers over your iPhone&apos;s, so calories aren&apos;t double counted. Verify the totals in the Health app match Garmin Connect.</p>
          <Link href="/profile/integrations/apple-health" className="block w-full rounded-2xl bg-primary py-4 text-center font-semibold text-white">
            Set up Apple Health
          </Link>
        </div>
      )}
    </div>
  );
}
