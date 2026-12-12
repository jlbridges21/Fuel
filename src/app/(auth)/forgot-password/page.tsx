"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    // Same message whether or not the account exists (no account enumeration).
    await supabaseBrowser()
      .auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/auth/callback?type=recovery` })
      .catch(() => undefined);
    setLoading(false);
    setDone(true);
  };

  return (
    <Card className="p-5">
      {done ? (
        <div className="text-center">
          <h1 className="font-display text-xl font-bold">Check your email</h1>
          <p className="mt-2 text-sm text-fg-muted">If an account exists for {email}, you&apos;ll get a link to reset your password.</p>
          <Link href="/login" className="mt-4 inline-block font-semibold text-primary">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <h1 className="font-display text-xl font-bold">Reset password</h1>
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Send reset link
          </Button>
          <Link href="/login" className="block text-center text-sm font-medium text-primary">
            Back to sign in
          </Link>
        </form>
      )}
    </Card>
  );
}
