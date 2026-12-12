"use client";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCircle2, ChevronDown, Copy, Heart, Loader2, PlayCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useHealthStatus } from "@/components/health/use-health-status";
import { Button, Card, cn } from "@/components/ui/primitives";
import { normalizeSettings, settingsForDate } from "@/lib/activity/adjust";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { todayIn } from "@/lib/dates";

const STEPS = ["Start", "Install", "Pair", "Allow", "First sync", "Auto sync", "Goals"] as const;

export default function AppleHealthSetup() {
  const me = useMe();
  const st = useHealthStatus();
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [code, setCode] = useState<string | null>(null);
  const [codeExp, setCodeExp] = useState<string | null>(null);
  const [startedAt] = useState(() => new Date().toISOString());
  const [done, setDone] = useState(false);
  const [help, setHelp] = useState(false);
  const shortcutUrl = st.data?.shortcut.url ?? null;
  const apple = st.data?.integrations.find((i) => i.provider === "apple_health");
  const synced = Boolean(apple?.last_success_at && apple.last_success_at > startedAt);
  const latest = st.data?.latest.find((r) => r.source === "apple_health");

  useEffect(() => {
    if (synced && step === 4) setStep(5);
  }, [synced, step]);

  // Poll while waiting for the first sync
  useEffect(() => {
    if (step !== 4 || synced) return;
    const t = setInterval(() => qc.invalidateQueries({ queryKey: ["health-status"] }), 3000);
    return () => clearInterval(t);
  }, [step, synced, qc]);

  const getCode = async () => {
    try {
      const r = await api<{ code: string; expires_at: string }>("/api/health/pairing-code", { method: "POST" });
      setCode(r.code);
      setCodeExp(r.expires_at);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const runWithCode = () => {
    if (!code) return;
    window.location.href = `shortcuts://run-shortcut?name=${encodeURIComponent("Point & Eat Health Sync")}&input=text&text=${encodeURIComponent(code)}`;
  };

  const chooseAdjust = async (adjust: boolean) => {
    if (!me.data) return;
    const cur = settingsForDate((me.data.activitySettings ?? []).map(normalizeSettings), todayIn(me.data.profile.timezone));
    const { effective_from: _e, ...rest } = cur;
    void _e;
    const body = { ...rest, primary_source: "apple_health", mode: adjust ? "wearable" : "fixed" } as Record<string, unknown>;
    for (const k of ["id", "user_id", "created_at"]) delete body[k];
    try {
      await api("/api/activity/settings", { method: "PUT", json: body });
      ["me", "day", "health-status"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setDone(true);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (done)
    return (
      <Shell step={STEPS.length} onBack={() => setDone(false)}>
        <div className="flex flex-col items-center pt-8 text-center">
          <CheckCircle2 className="h-16 w-16 text-success" />
          <h1 className="font-display mt-4 text-2xl font-bold">Apple Health is connected!</h1>
          <p className="mt-2 text-fg-muted">
            Last sync {apple?.last_success_at ? new Date(apple.last_success_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"}
            {latest?.active_kcal !== null && latest?.active_kcal !== undefined ? ` · ${Math.round(latest.active_kcal)} active kcal today` : ""}
          </p>
          <Link href="/" className="mt-8 w-full rounded-2xl bg-primary py-4 text-center font-semibold text-white">
            Done
          </Link>
        </div>
      </Shell>
    );

  return (
    <Shell step={step} onBack={step > 0 ? () => setStep(step - 1) : undefined}>
      {step === 0 && (
        <Panel icon={<Heart className="h-10 w-10 fill-[#ff2d55] text-[#ff2d55]" />} title="Connect Apple Health" text="Point & Eat can import your activity and calories burned from your Apple Watch and iPhone using a simple iPhone Shortcut.">
          <Big onClick={() => setStep(1)}>Get started</Big>
        </Panel>
      )}

      {step === 1 && (
        <Panel title="Install the shortcut" text="Install our free “Point & Eat Health Sync” shortcut. You only need to do this once.">
          {shortcutUrl ? (
            <>
              <a href={shortcutUrl} className="block w-full rounded-2xl bg-primary py-4 text-center text-lg font-semibold text-white">
                Install shortcut
              </a>
              <Tip>When the Shortcuts app opens, tap <b>Add Shortcut</b> at the bottom. Then come back to Point & Eat.</Tip>
              <Big variant="secondary" onClick={() => setStep(2)}>
                I added it
              </Big>
            </>
          ) : (
            <>
              <Tip>The shared shortcut link hasn&apos;t been set up yet. Ask the person who runs your Point & Eat app to publish it (it takes them about 10 minutes, once).</Tip>
              <Big variant="secondary" onClick={() => setStep(2)}>
                I already have the shortcut
              </Big>
            </>
          )}
        </Panel>
      )}

      {step === 2 && (
        <Panel title="Pair with Point & Eat" text="This links the shortcut to your Point & Eat account. The code works once and expires in 15 minutes.">
          {!code ? (
            <Big onClick={getCode}>Get my code</Big>
          ) : (
            <>
              <div className="rounded-3xl border-2 border-dashed border-primary/40 bg-primary-soft/40 py-5 text-center font-mono text-4xl font-extrabold tracking-widest" aria-label="Pairing code">
                {code}
              </div>
              <Big onClick={runWithCode}>
                <PlayCircle className="h-5 w-5" /> Open shortcut & pair
              </Big>
              <Button
                variant="secondary"
                className="w-full"
                onClick={async () => {
                  await navigator.clipboard.writeText(code).catch(() => undefined);
                  toast.success("Code copied");
                }}
              >
                <Copy className="h-4 w-4" /> Copy code
              </Button>
              <Tip>“Open shortcut & pair” passes the code automatically. If the shortcut asks for a code, paste it and tap Done.{codeExp ? ` Expires at ${new Date(codeExp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : ""}</Tip>
              <Big variant="secondary" onClick={() => setStep(3)}>
                Next
              </Big>
            </>
          )}
        </Panel>
      )}

      {step === 3 && (
        <Panel title="Allow Health access" text="When your iPhone asks, allow Point & Eat Health Sync to read:">
          <ul className="space-y-2 rounded-2xl bg-muted p-4 text-sm">
            {["Active Energy", "Resting Energy", "Steps", "Exercise Minutes", "Walking + Running Distance", "Weight (optional)"].map((x) => (
              <li key={x} className="flex items-center gap-2">
                <Check className="h-4 w-4 text-success" /> {x}
              </li>
            ))}
          </ul>
          <Tip>Tap <b>Allow</b> (or “Turn On All” then Allow). Shortcuts may also ask to send data to Point & Eat — tap <b>Always Allow</b>.</Tip>
          <Big onClick={() => setStep(4)}>Next</Big>
        </Panel>
      )}

      {step === 4 && (
        <Panel title="First sync" text={synced ? "Point & Eat received your data!" : "Run the shortcut once. Point & Eat will notice automatically."}>
          {synced ? (
            <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
          ) : (
            <>
              <div className="flex items-center justify-center gap-2 py-4 text-fg-muted">
                <Loader2 className="h-5 w-5 animate-spin" /> Waiting for your first sync…
              </div>
              <Big onClick={() => (window.location.href = `shortcuts://run-shortcut?name=${encodeURIComponent("Point & Eat Health Sync")}${code ? `&input=text&text=${encodeURIComponent(code)}` : ""}`)}>
                <PlayCircle className="h-5 w-5" /> Run Point & Eat Health Sync
              </Big>
              <Troubleshooting open={help} onToggle={() => setHelp((h) => !h)} />
            </>
          )}
        </Panel>
      )}

      {step === 5 && (
        <Panel title="Sync automatically (optional)" text={latest ? `Synced ✓ ${latest.active_kcal !== null ? `${Math.round(latest.active_kcal)} active kcal` : ""}${latest.steps !== null ? ` · ${latest.steps.toLocaleString()} steps` : ""}` : "Synced ✓"}>
          <ol className="space-y-2 rounded-2xl bg-muted p-4 text-sm">
            {[
              "Open the Shortcuts app → Automation tab.",
              "Tap + (New Automation) → Time of Day.",
              "Pick 12:00 PM, Repeat Daily, and choose Run Immediately.",
              "Tap Next, choose “Point & Eat Health Sync”, tap Done.",
              "Repeat for 9:00 PM (and 8 AM / 5 PM if you like).",
            ].map((x, i) => (
              <li key={x} className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">{i + 1}</span>
                {x}
              </li>
            ))}
          </ol>
          <Tip>iPhones may not read Health data while locked, so an automation can occasionally skip. You can always tap Sync in Point & Eat.</Tip>
          <Big onClick={() => setStep(6)}>Done — next</Big>
          <Big variant="secondary" onClick={() => setStep(6)}>
            Skip for now
          </Big>
        </Panel>
      )}

      {step === 6 && (
        <Panel title="Calorie goal" text="Point & Eat can use your activity to adjust your daily calorie goal.">
          <button onClick={() => chooseAdjust(true)} className="w-full rounded-2xl border border-line bg-card p-4 text-left">
            <div className="font-semibold">Automatically adjust my calorie goal</div>
            <div className="text-sm text-fg-muted">On active days, your goal goes up a bit. You can fine-tune this later.</div>
          </button>
          <button onClick={() => chooseAdjust(false)} className="w-full rounded-2xl border border-line bg-card p-4 text-left">
            <div className="font-semibold">Just show my activity</div>
            <div className="text-sm text-fg-muted">Your goal stays the same every day.</div>
          </button>
        </Panel>
      )}
    </Shell>
  );
}

function Shell({ step, onBack, children }: { step: number; onBack?: () => void; children: React.ReactNode }) {
  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col px-5">
      <div className="flex h-14 items-center gap-3">
        {onBack ? (
          <button onClick={onBack} className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </button>
        ) : (
          <Link href="/profile/integrations" className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <div className="flex flex-1 gap-1.5">
          {STEPS.map((s, i) => (
            <span key={s} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-line")} />
          ))}
        </div>
      </div>
      <div className="flex-1 py-6">{children}</div>
    </div>
  );
}

function Panel({ icon, title, text, children }: { icon?: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="fade-up space-y-4">
      {icon && <div className="flex justify-center pt-4">{icon}</div>}
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      <p className="text-fg-muted">{text}</p>
      <div className="space-y-3 pt-2">{children}</div>
    </div>
  );
}

function Big({ children, onClick, variant = "primary" }: { children: React.ReactNode; onClick: () => void; variant?: "primary" | "secondary" }) {
  return (
    <Button size="lg" variant={variant} className="w-full" onClick={onClick}>
      {children}
    </Button>
  );
}

function Tip({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-fg-muted">{children}</p>;
}

function Troubleshooting({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const items = [
    ["“Shortcut not found”", "Go back one step and install the shortcut, then tap Run again."],
    ["Code expired or already used", "Go back to Pair and tap Get my code for a fresh one."],
    ["Health access denied", "iPhone Settings → Health → Data Access & Devices → Shortcuts → turn on Active Energy and the others."],
    ["0 or no calories", "Wear your watch for a bit, or check the Health app shows Active Energy for today."],
    ["Sync failed / no internet", "Check your connection and run the shortcut again."],
    ["Automation doesn't run", "Make sure it's set to Run Immediately. iPhones may skip it while locked."],
  ];
  return (
    <Card className="overflow-hidden">
      <button onClick={onToggle} className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold" aria-expanded={open}>
        Having trouble? <ChevronDown className={cn("h-4 w-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="space-y-2 border-t border-line px-4 py-3 text-sm">
          {items.map(([t, d]) => (
            <div key={t}>
              <div className="font-medium">{t}</div>
              <div className="text-fg-muted">{d}</div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
