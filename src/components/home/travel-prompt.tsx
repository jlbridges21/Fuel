"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Card } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { NATIVE } from "@/lib/native/flag";
import { clocksDiffer, zoneName } from "@/lib/travel";

const KEY = "pe-zone-kept";
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const kept = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** Days follow the time zone on the account. After a flight, ask once whether to move it. */
export function TravelPrompt({ timeZone }: { timeZone: string }) {
  const qc = useQueryClient();
  const [device, setDevice] = useState(deviceZone);
  const [keep, setKeep] = useState(kept);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && setDevice(deviceZone());
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  const pair = `${timeZone}>${device}`;
  if (!NATIVE || keep === pair || !clocksDiffer(timeZone, device)) return null;
  const here = zoneName(device);
  const move = async () => {
    setBusy(true);
    try {
      await api("/api/me", { method: "PATCH", json: { timezone: device } });
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(false);
  };
  const stay = () => {
    setKeep(pair);
    try {
      localStorage.setItem(KEY, pair);
    } catch {
      /* asked again next time */
    }
  };
  return (
    <Card className="p-3.5" data-testid="travel-prompt">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Globe className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">Your iPhone is on {here} time</p>
          <p className="mt-0.5 text-[13px] text-fg-muted">Your days still follow {zoneName(timeZone)}. Meals you already logged stay on their days.</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button className="h-11 min-w-fit flex-1 px-3 text-sm" onClick={() => void move()} loading={busy}>
          Use {here}
        </Button>
        <Button variant="secondary" className="h-11 min-w-fit flex-1 px-3 text-sm" onClick={stay}>
          Keep {zoneName(timeZone)}
        </Button>
      </div>
    </Card>
  );
}
