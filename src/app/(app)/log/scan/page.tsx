"use client";
import { AiGate } from "@/components/ai-consent";
import { mealHref, NATIVE } from "@/lib/native/flag";
import { openCamera } from "@/lib/native/scans";
import { Camera, Keyboard, PenLine, Plus, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Analyzing } from "@/components/log/analyzing";
import { CameraCapture } from "@/components/log/camera";
import { HistoricalBanner, useLogContext } from "@/components/log/log-context";
import { Button, PageHeader, Textarea } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiError, errorMessage, haptic, newRequestId } from "@/lib/client/api";
import { useRefreshNutrition } from "@/lib/client/hooks";
import { compressImage, removeUploads, uploadImage } from "@/lib/client/image";
import type { FoodEntry } from "@/lib/nutrition/types";

interface Shot {
  blob: Blob;
  url: string;
}

/** The iPhone app has its own camera. This address only opens it, for links from elsewhere. */
function OpenNativeCamera() {
  const router = useRouter();
  useEffect(() => void openCamera().then(() => router.replace("/")), [router]);
  return null;
}

function ScanFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const { localDate, me } = useLogContext();
  const refresh = useRefreshNutrition();
  const maxPhotos = me.data?.ai.maxPhotos ?? 3;
  const [stage, setStage] = useState<"camera" | "review" | "analyzing">("camera");
  const [shots, setShots] = useState<Shot[]>([]);
  const [desc, setDesc] = useState("");
  const [noFood, setNoFood] = useState<{ message: string; questions: string[] } | null>(null);
  const requestId = useRef(newRequestId());
  const abort = useRef<AbortController | null>(null);
  const uploaded = useRef<string[]>([]);

  useEffect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const addFiles = (files: Blob[]) => {
    const room = maxPhotos - shots.length;
    const next = files.slice(0, Math.max(room, 0)).map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
    if (files.length > room) toast(`Up to ${maxPhotos} photos per meal.`);
    if (next.length) {
      setShots((s) => [...s, ...next]);
      requestId.current = newRequestId();
    }
    setStage("review");
  };

  const analyze = async () => {
    if (!shots.length) return;
    setStage("analyzing");
    abort.current = new AbortController();
    try {
      const paths: string[] = [];
      for (const s of shots) {
        const small = await compressImage(s.blob, "food");
        paths.push(await uploadImage(small, "meal-photos"));
      }
      uploaded.current = paths;
      const res = await api<{ status: "logged"; entry: FoodEntry } | { status: "no_food"; message: string; questions: string[] }>("/api/ai/photo", {
        method: "POST",
        json: { client_request_id: requestId.current, local_date: localDate, paths, description: desc.trim() || undefined },
        signal: abort.current.signal,
      });
      if (res.status === "logged") {
        haptic("success");
        refresh();
        router.replace(mealHref(res.entry.id, { isNew: true }));
      } else {
        setNoFood({ message: res.message, questions: res.questions });
        setStage("review");
        requestId.current = newRequestId();
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setStage("review");
      if (e instanceof ApiError && e.code.startsWith("ai_")) toast.error(e.message, { duration: 6000 });
      else toast.error(errorMessage(e));
      requestId.current = newRequestId();
    }
  };

  const cancel = () => {
    abort.current?.abort();
    setStage("review");
    toast("Stopped waiting. If the analysis had already finished, the meal may still appear in your log.");
    requestId.current = newRequestId();
  };

  if (stage === "camera")
    return (
      <CameraCapture
        onCapture={addFiles}
        onClose={() => (shots.length ? setStage("review") : router.back())}
        hint={shots.length ? `Photo ${shots.length + 1} of up to ${maxPhotos}` : "Center your meal"}
        startWithLibrary={params.get("upload") === "1" && !shots.length}
      />
    );

  if (stage === "analyzing") return <Analyzing imageUrl={shots[0]?.url} onCancel={cancel} />;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Review photo" back />
      <HistoricalBanner />
      <div className="space-y-4 px-4">
        <div className="keep-columns grid grid-cols-3 gap-2">
          {shots.map((s, i) => (
            <div key={s.url} className="relative aspect-square overflow-hidden rounded-2xl bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.url} alt={`Meal photo ${i + 1}`} className="h-full w-full object-cover" />
              <button
                onClick={() => {
                  URL.revokeObjectURL(s.url);
                  setShots((arr) => arr.filter((x) => x !== s));
                  requestId.current = newRequestId();
                }}
                className="absolute right-1.5 top-1.5 rounded-full bg-black/55 p-1 text-white"
                aria-label="Remove photo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          {shots.length < maxPhotos && (
            <button onClick={() => setStage("camera")} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line text-sm text-fg-muted">
              <Plus className="h-6 w-6" />
              {shots.length ? "Add angle" : "Add photo"}
            </button>
          )}
        </div>
        {shots.length > 1 ? (
          <p className="text-xs text-fg-muted">Multiple photos are treated as different angles of the same meal.</p>
        ) : (
          <p className="text-xs text-fg-muted" data-testid="scale-tip">Tip: for the most accurate portions, include a fork or your hand in the photo.</p>
        )}
        <Textarea rows={2} maxLength={500} placeholder="Add details (optional) — e.g. “cooked in butter”, “large bowl”" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <Button size="lg" className="w-full" onClick={analyze} disabled={!shots.length}>
          Analyze meal
        </Button>
        <p className="text-center text-xs text-fg-subtle">Photos are processed by an AI provider to estimate nutrition and are deleted after 90 days.</p>
      </div>

      <Sheet open={Boolean(noFood)} onOpenChange={(o) => !o && setNoFood(null)} title="No food found" description={noFood?.message}>
        <div className="space-y-2">
          {noFood?.questions.map((q) => (
            <p key={q} className="rounded-2xl bg-muted px-3 py-2 text-sm">
              {q}
            </p>
          ))}
          <Button
            className="w-full"
            onClick={() => {
              void removeUploads(uploaded.current);
              shots.forEach((s) => URL.revokeObjectURL(s.url));
              setShots([]);
              setNoFood(null);
              setStage("camera");
            }}
          >
            <Camera className="h-5 w-5" /> Retake photo
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => router.replace("/log/describe")}>
            <PenLine className="h-5 w-5" /> Describe it instead
          </Button>
          <Button variant="secondary" className="w-full" onClick={() => router.replace("/log/manual")}>
            <Keyboard className="h-5 w-5" /> Enter manually
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

export default function ScanPage() {
  return (
    <Suspense>
      <AiGate>
        {NATIVE ? <OpenNativeCamera /> : <ScanFlow />}
      </AiGate>
    </Suspense>
  );
}
