"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AgreeCheckbox } from "@/components/auth/agree";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { useSignOut } from "@/lib/client/sign-out";
import { useMe, type MeResponse } from "@/lib/client/hooks";
import { TERMS_VERSION } from "@/lib/consent-info";
import { NATIVE } from "@/lib/native/flag";

/** Apple's sheet has no place for the 18+ and Terms agreement, so it is asked right after the first sign-in. */
export function TermsGate({ me }: { me: MeResponse }) {
  const qc = useQueryClient();
  const refetch = useMe().refetch;
  const signOut = useSignOut();
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? me.profile.display_name ?? ""; // Apple's name can arrive a moment after this screen
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreed) return setError("Please confirm you're 18 or older and agree to the Terms and Privacy Policy.");
    setBusy(true);
    setError(null);
    try {
      if (name.trim() && name.trim() !== me.profile.display_name) await api("/api/me", { method: "PATCH", json: { display_name: name.trim() } });
      await api("/api/consent", { method: "POST", json: { kind: "terms", granted: true, version: TERMS_VERSION, source: NATIVE ? "ios" : "web" } });
      qc.setQueryData<MeResponse>(["me"], (d) => (d ? { ...d, auth: { ...d.auth, termsNeeded: false } } : d));
      await refetch();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  };

  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-8" data-testid="terms-gate">
      <Card className="p-5">
        <form onSubmit={submit} className="space-y-4">
          <div>
            <h1 className="font-display text-xl font-bold">Welcome to Point &amp; Eat</h1>
            <p className="text-sm text-fg-muted">50 free scans. No payment needed.</p>
          </div>
          <Field label="First name" htmlFor="name">
            <Input id="name" autoComplete="given-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <AgreeCheckbox checked={agreed} onChange={setAgreed} />
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            Continue
          </Button>
        </form>
      </Card>
      <p className="mt-4 text-center text-sm text-fg-muted">
        {me.auth.privateEmail ? "You chose to hide your email, so this is a new account. Already have one? " : "Not the account you expected? "}
        <button onClick={() => void signOut()} className="font-semibold text-primary">
          Sign out and use your email
        </button>
      </p>
    </div>
  );
}
