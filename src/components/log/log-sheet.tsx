"use client";
import { Barcode, Camera, Clock, Droplets, Image as ImageIcon, Keyboard, Mic, PenLine, ScanText, Search, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/components/ui/primitives";
import { WaterQuickAdd } from "@/components/home/water-card";
import { useMe, useSelectedDate } from "@/lib/client/hooks";
import { prettyDate, todayIn } from "@/lib/dates";

type Method = { key: string; label: string; icon: typeof Camera; href?: string; ai?: "photo" | "label" | "text" };

const SECONDARY: Method[] = [
  { key: "upload", label: "Upload Photo", icon: ImageIcon, href: "/log/scan?upload=1", ai: "photo" },
  { key: "describe", label: "Describe", icon: PenLine, href: "/log/describe", ai: "text" },
  { key: "voice", label: "Voice Log", icon: Mic, href: "/log/describe?voice=1", ai: "text" },
  { key: "label", label: "Scan Label", icon: ScanText, href: "/log/label", ai: "label" },
  { key: "search", label: "Search Food", icon: Search, href: "/log/search" },
  { key: "barcode", label: "Barcode", icon: Barcode, href: "/log/barcode" },
  { key: "favorites", label: "Favorites", icon: Star, href: "/log/favorites" },
  { key: "recent", label: "Recent", icon: Clock, href: "/log/favorites?tab=recent" },
  { key: "manual", label: "Manual", icon: Keyboard, href: "/log/manual" },
];

export function LogSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const me = useMe();
  const [date] = useSelectedDate(me.data?.profile.timezone);
  const [last, setLast] = useState<string | null>(null);
  const [view, setView] = useState<"methods" | "water">("methods");
  const ai = me.data?.ai.features ?? {};

  useEffect(() => {
    if (!open) return;
    setView("methods");
    try {
      setLast(localStorage.getItem("fuel-last-log-method"));
    } catch {
      /* ignore */
    }
  }, [open]);

  const go = (m: Method) => {
    try {
      localStorage.setItem("fuel-last-log-method", m.key);
    } catch {
      /* ignore */
    }
    onOpenChange(false);
    router.push(m.href!);
  };

  const today = me.data ? todayIn(me.data.profile.timezone) : null;
  const historical = date && today && date !== today;
  const scanEnabled = ai.photo !== false;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={view === "water" ? "Log water" : "Log food"} description={historical ? `Logging for ${prettyDate(date!)}` : undefined}>
      {view === "water" ? (
        <WaterQuickAdd date={date!} onDone={() => onOpenChange(false)} />
      ) : (
        <div className="space-y-3">
          <button
            onClick={() => go({ key: "scan", label: "Scan Food", icon: Camera, href: "/log/scan" })}
            disabled={!scanEnabled}
            className="flex w-full items-center gap-4 rounded-3xl bg-primary p-4 text-left text-white shadow-lg shadow-primary/25 transition active:scale-[0.98] disabled:opacity-50"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
              <Camera className="h-7 w-7" />
            </span>
            <span className="flex-1">
              <span className="block text-lg font-bold">Scan Food</span>
              <span className="block text-sm text-white/80">{scanEnabled ? "Snap a photo — we'll do the rest" : "AI scanning is unavailable right now"}</span>
            </span>
          </button>

          <div className="grid grid-cols-3 gap-2">
            {SECONDARY.map((m) => {
              const disabled = m.ai ? ai[m.ai] === false : false;
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  onClick={() => go(m)}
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

          <button onClick={() => setView("water")} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-left font-medium transition active:scale-[0.98]">
            <Droplets className="h-6 w-6 text-water" />
            <span className="flex-1">Log Water</span>
          </button>
          {me.data?.ai.budgetBlocked && (
            <p className="text-center text-xs text-fg-muted">The monthly AI budget has been reached. Search, favorites and manual entry still work.</p>
          )}
        </div>
      )}
    </Sheet>
  );
}
