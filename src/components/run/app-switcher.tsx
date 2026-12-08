"use client";
import { Check, ChevronDown } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/components/ui/primitives";
import { haptic } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";

export type Experience = "fuel" | "run";

const LAST_KEY: Record<Experience, string> = { fuel: "fuel-last-path-fuel", run: "fuel-last-path-run" };

export function rememberPath(exp: Experience, path: string) {
  try {
    localStorage.setItem("fuel-exp", exp);
    localStorage.setItem(LAST_KEY[exp], path);
  } catch {
    /* ignore */
  }
}

export function lastPath(exp: Experience): string {
  try {
    const p = localStorage.getItem(LAST_KEY[exp]);
    if (p && (exp === "run" ? p.startsWith("/run") : !p.startsWith("/run"))) return p;
  } catch {
    /* ignore */
  }
  return exp === "run" ? "/run" : "/";
}

export function storedExperience(): Experience | null {
  try {
    const v = localStorage.getItem("fuel-exp");
    return v === "run" || v === "fuel" ? v : null;
  } catch {
    return null;
  }
}

const OPTIONS: Array<{ key: Experience; name: string; text: string; logo: string }> = [
  { key: "fuel", name: "Fuel", text: "Nutrition & calorie tracking", logo: "/icons/flame-mark.png" },
  { key: "run", name: "Fuel Run", text: "Running & adaptive training", logo: "/icons/run-mark.png" },
];

/** Tappable logo + name in the top-left that opens the app-switching sheet. */
export function AppSwitcher({ current, subtitle, right }: { current: Experience; subtitle?: ReactNode; right?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const opt = OPTIONS.find((o) => o.key === current)!;
  const me = useMe();
  // Fuel Run is hidden for launch: without access, the logo is just a logo.
  const canSwitch = Boolean(me.data?.runEnabled) || current === "run";
  const go = (exp: Experience) => {
    haptic();
    setOpen(false);
    if (exp === current) return;
    // The theme accent follows the route (html[data-exp]); auth and query cache are shared.
    document.documentElement.setAttribute("data-exp", exp);
    try {
      localStorage.setItem("fuel-exp", exp);
    } catch {
      /* ignore */
    }
    router.push(lastPath(exp));
  };
  return (
    <>
      <div className="flex h-14 min-w-0 flex-1 items-center gap-2.5">
        <button type="button" onClick={() => canSwitch && setOpen(true)} disabled={!canSwitch} className="-ml-1 flex min-w-0 items-center gap-2.5 rounded-2xl px-1 py-1 text-left transition active:scale-[0.98]" aria-haspopup={canSwitch ? "dialog" : undefined} aria-label={canSwitch ? `${opt.name} — switch app` : opt.name}>
          <Image src={opt.logo} alt="" width={30} height={30} priority className="shrink-0" />
          <span className="min-w-0">
            <span className="flex items-center gap-1 text-xl font-extrabold leading-tight tracking-tight">
              {opt.name}
              {canSwitch && <ChevronDown className="h-4 w-4 text-fg-subtle" strokeWidth={2.5} aria-hidden />}
            </span>
            {subtitle && <span className="-mt-0.5 block truncate text-xs text-fg-muted">{subtitle}</span>}
          </span>
        </button>
        <div className="flex-1" />
        {right}
      </div>
      <Sheet open={open} onOpenChange={setOpen} title="Switch app" description="One account, two experiences.">
        <div className="space-y-2 pb-2" role="radiogroup" aria-label="Choose experience">
          {OPTIONS.map((o) => {
            const active = o.key === current;
            return (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => go(o.key)}
                className={cn("flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition active:scale-[0.99]", active ? "border-transparent ring-2" : "border-line bg-card", active && o.key === "run" && "bg-orange-50 ring-orange-500 dark:bg-orange-950/40", active && o.key === "fuel" && "bg-blue-50 ring-blue-600 dark:bg-blue-950/40")}
              >
                <Image src={o.logo} alt="" width={44} height={44} />
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold">{o.name}</span>
                  <span className="block text-sm text-fg-muted">{o.text}</span>
                </span>
                {active ? <Check className={cn("h-5 w-5", o.key === "run" ? "text-orange-600" : "text-blue-600")} aria-label="Current" /> : <ChevronDown className="h-4 w-4 -rotate-90 text-fg-subtle" aria-hidden />}
              </button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}
