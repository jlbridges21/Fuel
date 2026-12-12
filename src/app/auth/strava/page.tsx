"use client";
import { CheckCircle2, XCircle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

/**
 * Landing page after Strava's approval screen. If this browser is signed in to
 * Point & Eat it continues straight to the Strava settings page; otherwise (e.g. iOS
 * opened Safari instead of the Home Screen app) it explains how to get back.
 */
export default function StravaReturn() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const q = useSearchParams();
  const connected = q.get("connected") === "1";
  const error = q.get("error");
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const next = `/profile/integrations/strava?${connected ? "connected=1" : `error=${encodeURIComponent(error ?? "unexpected")}`}`;
    fetch("/api/me", { cache: "no-store" })
      .then((r) => (r.ok ? window.location.replace(next) : setSignedOut(true)))
      .catch(() => setSignedOut(true));
  }, [connected, error]);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-8 text-center">
      {connected ? <CheckCircle2 className="h-12 w-12 text-success" /> : <XCircle className="h-12 w-12 text-warning" />}
      <h1 className="font-display text-xl font-bold">{connected ? "Strava is connected" : "Strava wasn't connected"}</h1>
      {signedOut ? (
        <p className="max-w-xs text-sm text-fg-muted">
          {connected ? "Your workouts are being imported. " : "Nothing was changed. "}
          Open <b>Point & Eat</b> from your Home Screen to continue. You can close this page.
        </p>
      ) : (
        <p className="text-sm text-fg-muted">Returning to Point & Eat…</p>
      )}
    </div>
  );
}
