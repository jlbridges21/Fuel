"use client";
import { aiLimitMessage } from "@/lib/ai-limit-text";
import { Barcode, Camera, Droplets, Dumbbell, Image as ImageIcon, Keyboard, Link2, Mic, PenLine, Scale, ScanText, Search, Star, Store, Utensils } from "lucide-react";
import { openSheet } from "@/components/health/sheet-bus";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/components/ui/primitives";
import { WaterQuickAdd } from "@/components/home/water-card";
import { useMe, useSelectedDate } from "@/lib/client/hooks";
import { outOfScans } from "@/lib/client/paywall";
import { useAiConsent } from "@/lib/client/ai-consent";
import { prettyDate, todayIn } from "@/lib/dates";
import { NATIVE } from "@/lib/native/flag";
import { openCamera, prepareCamera, type CameraMode } from "@/lib/native/scans";

type Method = { key: string; label: string; icon: typeof Camera; href?: string; ai?: "photo" | "label" | "text" };

const SECONDARY: Method[] = [
  { key: "describe", label: "Describe", icon: PenLine, href: "/log/describe", ai: "text" },
  { key: "voice", label: "Voice Log", icon: Mic, href: "/log/describe?voice=1", ai: "text" },
  { key: "upload", label: "Upload Photo", icon: ImageIcon, href: "/log/scan?upload=1", ai: "photo" },
  { key: "search", label: "Search Food", icon: Search, href: "/log/search" },
  { key: "label", label: "Scan Label", icon: ScanText, href: "/log/label", ai: "label" },
  { key: "barcode", label: "Barcode", icon: Barcode, href: "/log/barcode" },
  { key: "favorites", label: "Favorites", icon: Star, href: "/log/favorites" },
  { key: "meals", label: "My Meals", icon: Utensils, href: "/log/favorites?tab=meals" },
  { key: "restaurants", label: "Restaurants", icon: Store, href: "/log/restaurants" },
  { key: "recipe", label: "Recipe Link", icon: Link2, href: "/log/recipe" },
  { key: "manual", label: "Manual", icon: Keyboard, href: "/log/manual" },
];

/** In the iPhone app these are all one camera. */
const CAMERA: Record<string, { mode: CameraMode; library?: boolean }> = { scan: { mode: "food" }, upload: { mode: "food", library: true }, label: { mode: "label" }, barcode: { mode: "barcode" } };

export function LogSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const me = useMe();
  const [date] = useSelectedDate(me.data?.profile.timezone);
  const [last, setLast] = useState<string | null>(null);
  const [view, setView] = useState<"methods" | "water">("methods");
  const ai = me.data?.ai.features ?? {};
  const consent = useAiConsent();
  const today = me.data ? todayIn(me.data.profile.timezone) : null;
  const historical = date && today && date !== today;

  useEffect(() => {
    if (!open) return;
    setView("methods");
    try {
      setLast(localStorage.getItem("fuel-last-log-method"));
    } catch {
      /* ignore */
    }
  }, [open]);

  // Get the camera ready while they're choosing, so it opens at once.
  useEffect(() => {
    if (open) prepareCamera();
  }, [open]);

  const go = async (m: Method) => {
    try {
      localStorage.setItem("fuel-last-log-method", m.key);
    } catch {
      /* ignore */
    }
    onOpenChange(false);
    const camera = NATIVE ? CAMERA[m.key] : undefined;
    if (m.ai && outOfScans()) return;
    if (!camera) return router.push(m.href!);
    if (camera.mode !== "barcode" && !(await consent.ensure())) return;
    await openCamera({ ...camera, ...(historical ? { day: date!, dayLabel: prettyDate(date!) } : {}) });
  };

  const scanEnabled = ai.photo !== false;
  const left = me.data?.plan?.remaining;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={view === "water" ? "Log water" : "Log food"} description={historical ? `Logging for ${prettyDate(date!)}` : undefined}>
      {view === "water" ? (
        <WaterQuickAdd date={date!} onDone={() => onOpenChange(false)} />
      ) : (
        <div className="space-y-3">
          <button
            onClick={() => void go({ key: "scan", label: "Scan Food", icon: Camera, href: "/log/scan" })}
            disabled={!scanEnabled}
            className="flex w-full items-center gap-4 rounded-3xl bg-primary p-4 text-left text-white shadow-lg shadow-primary/25 transition active:scale-[0.98] disabled:opacity-50"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
              <Camera className="h-7 w-7" />
            </span>
            <span className="flex-1">
              <span className="block text-lg font-bold">Scan Food</span>
              <span className="block text-sm text-white/80">{scanEnabled ? "Snap a photo, and we'll do the rest" : "AI scanning is unavailable right now"}</span>
              {scanEnabled && typeof left === "number" && <span className="block text-sm font-semibold">{left === 0 ? "No free scans left" : `${left} free ${left === 1 ? "scan" : "scans"} left`}</span>}
            </span>
          </button>

          <div className="keep-columns grid grid-cols-3 gap-2">
            {SECONDARY.map((m) => {
              const disabled = m.ai ? ai[m.ai] === false : false;
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  onClick={() => void go(m)}
                  disabled={disabled}
                  className={cn(
                    "relative flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-card px-2 py-3.5 text-[13px] font-medium transition active:scale-[0.97] disabled:opacity-40",
                    last === m.key && "border-primary/50",
                  )}
                >
                  <Icon className="h-6 w-6 text-primary dark:text-primary-bright" />
                  {m.label}
                  {last === m.key && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-primary" aria-label="Recently used" />}
                </button>
              );
            })}
          </div>

          <p className="pt-1 text-[12px] font-semibold uppercase tracking-wide text-fg-muted">Health & activity</p>
          <div className="keep-columns grid grid-cols-3 gap-2">
            <button onClick={() => (onOpenChange(false), openSheet({ kind: "weigh" }))} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-card px-2 py-3.5 text-[13px] font-medium transition active:scale-[0.97]">
              <Scale className="h-6 w-6 text-primary dark:text-primary-bright" />
              Weigh In
            </button>
            <button onClick={() => (onOpenChange(false), openSheet({ kind: "workout" }))} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-card px-2 py-3.5 text-[13px] font-medium transition active:scale-[0.97]">
              <Dumbbell className="h-6 w-6 text-success" />
              Log Workout
            </button>
            <button onClick={() => setView("water")} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line bg-card px-2 py-3.5 text-[13px] font-medium transition active:scale-[0.97]">
              <Droplets className="h-6 w-6 text-water" />
              Log Water
            </button>
          </div>
          {me.data?.ai.budgetBlocked && me.data.ai.budgetResetsAt && (
            <p className="text-center text-xs text-fg-muted">{aiLimitMessage(me.data.ai.budgetResetsAt)}</p>
          )}
        </div>
      )}
    </Sheet>
  );
}
