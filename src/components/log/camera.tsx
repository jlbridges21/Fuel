"use client";
import { Camera, ImagePlus, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, cn } from "@/components/ui/primitives";

/**
 * Camera capture with a rear-camera getUserMedia preview, falling back to the
 * native file input (with `capture`) when direct camera access isn't available.
 */
export function CameraCapture({
  onCapture,
  onClose,
  hint,
  frame = "food",
  startWithLibrary = false,
}: {
  onCapture: (files: Blob[]) => void;
  onClose?: () => void;
  hint?: string;
  frame?: "food" | "label" | "barcode";
  startWithLibrary?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const nativeRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<"starting" | "live" | "fallback">(startWithLibrary ? "fallback" : "starting");
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    if (startWithLibrary) {
      libraryRef.current?.click();
      return;
    }
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("fallback");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStatus("live");
      } catch (e) {
        const name = (e as DOMException)?.name;
        setError(name === "NotAllowedError" ? "Camera access is blocked. You can still take or choose a photo below, or allow camera access in Settings → Safari → Camera." : null);
        setStatus("fallback");
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [startWithLibrary, stop]);

  const shoot = async () => {
    const v = videoRef.current;
    if (!v) return;
    // The stream may still be warming up — wait briefly for the first frame.
    for (let i = 0; i < 20 && !v.videoWidth; i++) await new Promise((r) => setTimeout(r, 100));
    if (!v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.92));
    if (blob) {
      try {
        navigator.vibrate?.(8);
      } catch {
        /* noop */
      }
      onCapture([blob]);
    }
  };

  const onFiles = (list: FileList | null) => {
    if (!list?.length) return;
    onCapture([...list]);
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-black text-white">
      <div className="pt-safe absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-3">
        {onClose && (
          <button onClick={onClose} className="rounded-full bg-black/40 p-2.5 backdrop-blur" aria-label="Close camera">
            <X className="h-6 w-6" />
          </button>
        )}
        {hint && <span className="rounded-full bg-black/40 px-3 py-1.5 text-sm backdrop-blur">{hint}</span>}
        <span className="w-10" />
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        <video ref={videoRef} playsInline muted className={cn("h-full w-full object-cover", status !== "live" && "hidden")} />
        {status === "live" && (
          <div
            className={cn(
              "pointer-events-none absolute rounded-3xl border-2 border-white/70",
              frame === "food" && "aspect-square w-[78%]",
              frame === "label" && "aspect-[3/4] w-[70%]",
              frame === "barcode" && "aspect-[2/1] w-[80%]",
            )}
          />
        )}
        {status === "starting" && <RefreshCw className="h-8 w-8 animate-spin text-white/60" />}
        {status === "fallback" && (
          <div className="max-w-xs space-y-4 px-6 text-center">
            <Camera className="mx-auto h-12 w-12 text-white/70" />
            <p className="text-sm text-white/80">{error ?? "Take a photo with your camera or choose one from your library."}</p>
            <Button size="lg" className="w-full" onClick={() => nativeRef.current?.click()}>
              <Camera className="h-5 w-5" /> Take photo
            </Button>
          </div>
        )}
      </div>

      <div className="pb-safe flex items-center justify-around px-8 py-6">
        <button onClick={() => libraryRef.current?.click()} className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15" aria-label="Choose from library">
          <ImagePlus className="h-6 w-6" />
        </button>
        <button
          onClick={status === "live" ? shoot : () => nativeRef.current?.click()}
          className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white/80 transition active:scale-95"
          aria-label="Take photo"
        >
          <span className="h-16 w-16 rounded-full bg-white" />
        </button>
        <span className="w-12" />
      </div>

      <input ref={libraryRef} type="file" accept="image/*" multiple={frame === "food"} className="hidden" onChange={(e) => onFiles(e.target.files)} />
      <input ref={nativeRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onFiles(e.target.files)} />
    </div>
  );
}
