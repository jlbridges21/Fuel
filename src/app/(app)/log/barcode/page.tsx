"use client";
import { Keyboard, PenLine, ScanLine, ScanText, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FoodQuantityLogger, type ReferenceFood } from "@/components/log/food-quantity";
import { HistoricalBanner } from "@/components/log/log-context";
import { Button, Card, Input, PageHeader, Spinner } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { acquireCamera, cameraSupported, releaseCamera } from "@/lib/client/camera-stream";

type Detector = { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];

async function makeDetector(): Promise<Detector> {
  const native = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (native) {
    try {
      const supported = (await native.getSupportedFormats?.()) ?? FORMATS;
      if (FORMATS.some((f) => supported.includes(f))) return new native({ formats: FORMATS });
    } catch {
      /* use ponyfill */
    }
  }
  const mod = await import("barcode-detector/ponyfill");
  // Self-hosted WASM (no third-party CDN at runtime).
  mod.prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? "/wasm/zxing_reader.wasm" : prefix + path) },
  });
  return new mod.BarcodeDetector({ formats: FORMATS as never });
}

export default function BarcodePage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<"starting" | "scanning" | "no-camera" | "looking" | "found" | "not-found">("starting");
  const [code, setCode] = useState("");
  const [product, setProduct] = useState<ReferenceFood | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<() => void>(() => undefined);

  const lookup = async (barcode: string) => {
    stopRef.current();
    setStatus("looking");
    setCode(barcode);
    setError(null);
    try {
      const res = await api<{ product: ReferenceFood | null }>(`/api/foods/barcode?code=${encodeURIComponent(barcode)}`);
      if (res.product && res.product.per100g.calories !== null && res.product.per100g.calories !== undefined) {
        setProduct(res.product);
        setStatus("found");
      } else setStatus("not-found");
    } catch (e) {
      setError(errorMessage(e));
      setStatus("not-found");
    }
  };

  useEffect(() => {
    let held = false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    stopRef.current = () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (videoRef.current) videoRef.current.srcObject = null;
      if (held) releaseCamera();
      held = false;
    };
    (async () => {
      try {
        if (!cameraSupported()) throw new Error("no camera");
        held = true;
        const stream = await acquireCamera().catch((e) => {
          held = false;
          throw e;
        });
        if (stopped) return;
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play().catch(() => undefined);
        const detector = await makeDetector();
        setStatus("scanning");
        const tick = async () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2) {
              const found = await detector.detect(v);
              const raw = found.find((f) => /^\d{6,14}$/.test(f.rawValue))?.rawValue;
              if (raw) {
                navigator.vibrate?.(15);
                return lookup(raw);
              }
            }
          } catch {
            /* keep scanning */
          }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch {
        if (!stopped) setStatus("no-camera");
      }
    })();
    return () => stopRef.current();
  }, []);

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Scan barcode" back />
      <HistoricalBanner />
      <div className="space-y-4 px-4">
        {status === "found" && product ? (
          <FoodQuantityLogger food={product} method="barcode" />
        ) : (
          <>
            {(status === "starting" || status === "scanning") && (
              <div className="relative aspect-[4/3] overflow-hidden rounded-3xl bg-black">
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-x-[10%] top-1/2 h-[38%] -translate-y-1/2 rounded-2xl border-2 border-white/80" />
                <div className="absolute inset-x-0 bottom-3 text-center text-sm font-medium text-white/90">{status === "starting" ? "Starting camera…" : "Point at a barcode"}</div>
              </div>
            )}
            {status === "no-camera" && (
              <Card className="p-4 text-sm text-fg-muted">
                <ScanLine className="mb-2 h-6 w-6 text-primary" />
                Camera scanning isn&apos;t available here. Type the numbers under the barcode instead.
              </Card>
            )}
            {status === "looking" && (
              <Card className="flex items-center gap-3 p-4">
                <Spinner /> Looking up {code}…
              </Card>
            )}
            {status === "not-found" && (
              <Card className="space-y-3 p-4">
                <p className="font-semibold">{error ?? `We couldn't find product ${code}.`}</p>
                <p className="text-sm text-fg-muted">Try one of these instead:</p>
                <div className="grid grid-cols-2 gap-2">
                  <Link href="/log/label" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <ScanText className="h-4 w-4" /> Scan label
                  </Link>
                  <Link href="/log/describe" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <PenLine className="h-4 w-4" /> Describe
                  </Link>
                  <Link href="/log/search" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <Search className="h-4 w-4" /> Search
                  </Link>
                  <Link href="/log/manual" className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-3 text-sm font-medium">
                    <Keyboard className="h-4 w-4" /> Manual
                  </Link>
                </div>
              </Card>
            )}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (/^\d{6,14}$/.test(code)) void lookup(code);
              }}
            >
              <Input inputMode="numeric" placeholder="Enter barcode number" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 14))} aria-label="Barcode number" />
              <Button type="submit" disabled={!/^\d{6,14}$/.test(code)}>
                Look up
              </Button>
            </form>
            <p className="text-center text-[11px] text-fg-subtle">Product data © Open Food Facts contributors (ODbL).</p>
          </>
        )}
      </div>
    </div>
  );
}
