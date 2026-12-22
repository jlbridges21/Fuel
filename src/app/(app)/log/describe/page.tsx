"use client";
import { AiGate } from "@/components/ai-consent";
import { mealHref } from "@/lib/native/flag";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { toast } from "sonner";
import { Analyzing } from "@/components/log/analyzing";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { VoiceInput } from "@/components/log/voice-input";
import { Button, PageHeader, Textarea } from "@/components/ui/primitives";
import { api, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import type { FoodEntry } from "@/lib/nutrition/types";

const EXAMPLES = [
  "Two scrambled eggs, three slices of bacon and a piece of toast",
  "A medium banana and a scoop of vanilla whey protein",
  "Chick-fil-A chicken sandwich and medium fries",
  "8 oz grilled chicken and a cup of rice",
];

function DescribeFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const voice = params.get("voice") === "1";
  const { localDate, me } = useLogContext();
  const refresh = useRefreshNutrition();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [usedVoice, setUsedVoice] = useState(voice);
  const [questions, setQuestions] = useState<string[]>([]);
  const rid = useRef(newRequestId());
  const serverVoice = Boolean(me.data?.integrations.transcription && me.data?.ai.features.transcription);

  const submit = async () => {
    if (text.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await api<{ status: "logged"; entry: FoodEntry } | { status: "no_food"; message: string; questions: string[] }>("/api/ai/text", {
        method: "POST",
        json: { client_request_id: rid.current, local_date: localDate, text: text.trim(), method: usedVoice ? "voice" : "text" },
      });
      if (res.status === "logged") {
        haptic("success");
        refresh();
        router.replace(mealHref(res.entry.id, { isNew: true }));
        return;
      }
      setQuestions(res.questions.length ? res.questions : [res.message]);
      rid.current = newRequestId();
    } catch (e) {
      toast.error(errorMessage(e));
      rid.current = newRequestId();
    }
    setBusy(false);
  };

  if (busy) return <Analyzing messages={["Reading your description…", "Identifying foods…", "Estimating portions…", "Calculating nutrition…"]} />;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title={voice ? "Voice log" : "Describe your meal"} back />
      <HistoricalBanner />
      <div className="space-y-4 px-4">
        <Textarea
          rows={5}
          autoFocus={!voice}
          maxLength={1500}
          placeholder="What did you eat? Include amounts if you know them."
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setQuestions([]);
          }}
          aria-label="Meal description"
        />
        <VoiceInput
          serverAvailable={serverVoice}
          maxSeconds={me.data?.ai.maxRecordingSeconds ?? 60}
          autoStart={voice}
          onText={(t, mode) => {
            setUsedVoice(true);
            setText((cur) => (mode === "replace" ? t : [cur.trim(), t].filter(Boolean).join(" ")));
          }}
        />
        {questions.length > 0 && (
          <div className="rounded-2xl border border-warning/30 bg-warning/5 p-3 text-sm">
            <p className="font-medium">Add a bit more detail:</p>
            <ul className="mt-1 list-disc pl-5 text-fg-muted">
              {questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ul>
          </div>
        )}
        <Button size="lg" className="w-full" onClick={submit} disabled={text.trim().length < 2}>
          Log meal
        </Button>
        {!text && (
          <div className="space-y-2 pt-2">
            <p className="text-[13px] font-medium text-fg-muted">Try something like</p>
            {EXAMPLES.map((ex) => (
              <button key={ex} onClick={() => setText(ex)} className="block w-full rounded-2xl border border-line bg-card px-4 py-3 text-left text-sm text-fg-muted active:bg-muted">
                “{ex}”
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function DescribePage() {
  return (
    <Suspense>
      <AiGate>
        <DescribeFlow />
      </AiGate>
    </Suspense>
  );
}
