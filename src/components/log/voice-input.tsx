"use client";
import { useAiConsent } from "@/lib/client/ai-consent";
import { NATIVE } from "@/lib/native/flag";
import { apiFetch } from "@/lib/client/http";
import { Loader2, Mic, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, cn } from "@/components/ui/primitives";
import { ApiError } from "@/lib/client/api";
import { isStandalone } from "@/lib/client/hooks";

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognition(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return undefined;
}

/**
 * Voice input: browser speech recognition when available (not in installed
 * iOS web apps, where it's unreliable), otherwise a short recording sent for
 * server transcription. Audio is never stored. Result is editable text.
 */
export function VoiceInput({
  onText,
  serverAvailable,
  maxSeconds = 60,
  autoStart = false,
}: {
  onText: (text: string, mode: "append" | "replace") => void;
  serverAvailable: boolean;
  maxSeconds?: number;
  autoStart?: boolean;
}) {
  const [state, setState] = useState<"idle" | "listening" | "recording" | "transcribing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [supported, setSupported] = useState<"speech" | "recorder" | "none" | null>(null);
  const rec = useRef<SpeechRec | null>(null);
  const media = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; canceled: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(false);
  const consent = useAiConsent();

  useEffect(() => {
    const SR = getSpeechRecognition();
    // iOS offers speech recognition only in Safari itself, not in installed or bundled apps.
    const iosStandalone = (NATIVE || isStandalone()) && /iphone|ipad|ipod/i.test(navigator.userAgent);
    const canRecord = serverAvailable && typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
    if (SR && !iosStandalone) setSupported("speech");
    else if (canRecord) setSupported("recorder");
    else if (SR) setSupported("speech");
    else setSupported("none");
  }, [serverAvailable]);

  useEffect(() => {
    if (autoStart && supported && supported !== "none" && !started.current) {
      started.current = true;
      void start();
    }
  }, [autoStart, supported]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => cleanup(), []);

  function cleanup() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    rec.current?.abort();
    rec.current = null;
    if (media.current) {
      media.current.canceled = true;
      if (media.current.recorder.state !== "inactive") media.current.recorder.stop();
      media.current.stream.getTracks().forEach((t) => t.stop());
      media.current = null;
    }
  }

  function startTimer(onLimit: () => void) {
    setSeconds(0);
    timer.current = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= maxSeconds) onLimit();
        return s + 1;
      });
    }, 1000);
  }

  async function start() {
    if (supported === "speech") {
      const SR = getSpeechRecognition()!;
      const r = new SR();
      r.lang = navigator.language || "en-US";
      r.interimResults = true;
      r.continuous = true;
      let finalText = "";
      r.onresult = (e) => {
        let interim = "";
        finalText = "";
        for (let i = 0; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) finalText += res[0].transcript;
          else interim += res[0].transcript;
        }
        onText((finalText + interim).trim(), "replace");
      };
      r.onerror = (e) => {
        if (e.error === "not-allowed") toast.error("Microphone access is blocked. Allow it in Settings, or use your keyboard's dictation 🎤.");
        else if (e.error !== "aborted" && e.error !== "no-speech") {
          // Fall back to recording if speech recognition fails.
          if (serverAvailable && typeof MediaRecorder !== "undefined") setSupported("recorder");
        }
      };
      r.onend = () => {
        if (timer.current) clearInterval(timer.current);
        setState("idle");
      };
      rec.current = r;
      try {
        r.start();
        setState("listening");
        startTimer(() => r.stop());
      } catch {
        setSupported(serverAvailable ? "recorder" : "none");
      }
      return;
    }
    if (supported === "recorder") {
      if (!(await consent.ensure())) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = pickMime();
        const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        const ctx = { recorder, stream, chunks: [] as Blob[], canceled: false };
        media.current = ctx;
        const startedAt = Date.now();
        recorder.ondataavailable = (e) => e.data.size && ctx.chunks.push(e.data);
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          if (timer.current) clearInterval(timer.current);
          if (ctx.canceled) return setState("idle");
          const blob = new Blob(ctx.chunks, { type: recorder.mimeType || mime || "audio/webm" });
          const duration = (Date.now() - startedAt) / 1000;
          if (blob.size < 1000 || duration < 0.8) {
            setState("idle");
            return toast("That was too short — try again.");
          }
          setState("transcribing");
          try {
            const fd = new FormData();
            fd.append("audio", blob, "voice");
            fd.append("duration", String(Math.round(duration)));
            const res = await apiFetch("/api/ai/transcribe", { method: "POST", body: fd });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new ApiError(res.status, data.code ?? "error", data.error ?? "Transcription failed.");
            onText(String(data.text ?? ""), "append");
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Transcription failed. You can type instead.");
          } finally {
            setState("idle");
          }
        };
        recorder.start();
        setState("recording");
        startTimer(() => recorder.state !== "inactive" && recorder.stop());
      } catch (e) {
        const name = (e as DOMException)?.name;
        toast.error(name === "NotAllowedError" ? "Microphone access is blocked. Allow it in Settings, or tap the 🎤 on your keyboard to dictate." : "Couldn't start recording.");
        setState("idle");
      }
    }
  }

  function stop() {
    if (state === "listening") rec.current?.stop();
    if (state === "recording" && media.current?.recorder.state !== "inactive") media.current?.recorder.stop();
  }

  function cancel() {
    cleanup();
    setState("idle");
  }

  if (supported === "none") {
    return <p className="rounded-2xl bg-muted px-3 py-2.5 text-[13px] text-fg-muted">Voice recording isn&apos;t available here. Tap the 🎤 microphone on your iPhone keyboard to dictate instead.</p>;
  }
  if (supported === null) return null;

  const active = state === "listening" || state === "recording";
  return (
    <div className="flex items-center gap-3">
      {state === "transcribing" ? (
        <Button variant="secondary" disabled className="flex-1">
          <Loader2 className="h-5 w-5 animate-spin" /> Transcribing…
        </Button>
      ) : active ? (
        <>
          <Button variant="danger" className="flex-1" onClick={stop}>
            <Square className="h-4 w-4 fill-current" /> Stop · {String(Math.floor(seconds / 60))}:{String(seconds % 60).padStart(2, "0")}
          </Button>
          <Button variant="ghost" size="icon" onClick={cancel} aria-label="Cancel recording">
            <X className="h-5 w-5" />
          </Button>
        </>
      ) : (
        <Button variant="secondary" className="flex-1" onClick={start}>
          <Mic className="h-5 w-5" /> Speak
        </Button>
      )}
      {active && <span className={cn("h-3 w-3 animate-pulse rounded-full bg-danger")} aria-label="Recording" />}
    </div>
  );
}
