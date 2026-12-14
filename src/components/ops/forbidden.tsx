"use client";
import { ShieldX } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { supabaseBrowser } from "@/lib/supabase/client";

/** 403 for signed-in accounts without the Owner or Staff role. */
export function Forbidden({ email }: { email: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-6 text-fg">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-card p-6 text-center shadow-[var(--shadow)]">
        <ShieldX className="mx-auto mb-3 h-8 w-8 text-danger" aria-hidden />
        <h1 className="text-lg font-semibold">403 — No admin access</h1>
        <p className="mt-2 text-sm text-fg-muted">
          {email} isn&apos;t an Owner or Staff account. Ask an owner to add you in Settings → Team.
        </p>
        <Button
          className="mt-5 w-full"
          variant="outline"
          onClick={async () => {
            await supabaseBrowser().auth.signOut();
            // Hard navigation on purpose: clears in-memory state after signing out.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.href = "/login";
          }}
        >
          Sign in with a different account
        </Button>
      </div>
    </main>
  );
}
