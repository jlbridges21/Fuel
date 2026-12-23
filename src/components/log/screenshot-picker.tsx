"use client";
import { useAiConsent } from "@/lib/client/ai-consent";
import { Camera, ImagePlus, Loader2, X } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Card } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { compressImage } from "@/lib/client/image";
import type { ExtractedWorkout } from "@/lib/activity/screenshot";

const blobToBase64 = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = () => rej(new Error("Couldn't read the image."));
    r.readAsDataURL(b);
  });

/** Pick 1–N screenshots of one workout and extract its values for review. Images are never stored. */
export function ScreenshotPicker({ endpoint, onExtracted, maxPhotos, available }: { endpoint: string; onExtracted: (x: ExtractedWorkout) => void; maxPhotos: number; available: boolean }) {
  const [files, setFiles] = useState<Array<{ url: string; blob: Blob }>>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = async (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list).slice(0, maxPhotos - files.length)) {
      try {
        const blob = await compressImage(f, "label");
        next.push({ url: URL.createObjectURL(blob), blob });
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
    setFiles(next);
  };
  const consent = useAiConsent();
  const analyze = async () => {
    if (!(await consent.ensure())) return;
    setBusy(true);
    try {
      const images = await Promise.all(files.map(async (f) => ({ base64: await blobToBase64(f.blob), mediaType: "image/jpeg" as const })));
      const r = await api<{ extracted: ExtractedWorkout }>(endpoint, { method: "POST", json: { images } });
      if (!r.extracted.is_workout) toast.error("That doesn't look like a workout summary. Try another screenshot or enter details manually.");
      else onExtracted(r.extracted);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  if (!available) return <Card className="p-4 text-sm text-fg-muted">Screenshot analysis is unavailable right now (AI paused or not configured). You can still enter your workout manually.</Card>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-fg-muted">Add up to {maxPhotos} screenshots of the same workout (Runna, Garmin Connect, Apple Fitness, treadmill…). Images are analysed and then discarded — they aren&apos;t stored.</p>
      <div className="keep-columns grid grid-cols-3 gap-2">
        {files.map((f, i) => (
          <div key={f.url} className="relative aspect-[9/16] overflow-hidden rounded-2xl border border-line bg-muted">
            <Image src={f.url} alt={`Screenshot ${i + 1}`} fill unoptimized className="object-cover" />
            <button className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove screenshot ${i + 1}`}>
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {files.length < maxPhotos && (
          <button onClick={() => input.current?.click()} className="flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line text-sm font-semibold text-fg-muted">
            <ImagePlus className="h-6 w-6" /> Add
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
      <Button className="w-full" size="lg" disabled={!files.length || busy} onClick={analyze}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />} {busy ? "Reading your screenshots…" : "Extract workout"}
      </Button>
    </div>
  );
}
