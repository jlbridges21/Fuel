"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CodeForm } from "@/components/auth/code-form";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const clean = email.trim().toLowerCase();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    // Same next step whether or not the account exists (no account enumeration).
    const { error: err } = await supabaseBrowser().auth.resetPasswordForEmail(clean);
    setLoading(false);
    if (err && !err.status) return setError("Couldn't reach Point & Eat. Check your connection and try again.");
    setSentAt(Date.now());
  };

  return (
    <Card className="p-5">
      {sentAt ? (
        <CodeForm email={clean} purpose="recovery" sentAt={sentAt} onVerified={() => router.replace("/reset-password")} onBack={() => setSentAt(null)} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div>
            <h1 className="font-display text-xl font-bold">Reset password</h1>
            <p className="mt-1 text-sm text-fg-muted">We&apos;ll email you a 6-digit code.</p>
          </div>
          <Field label="Email" htmlFor="email">
            <Input id="email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Send code
          </Button>
          <Link href="/login" className="block text-center text-sm font-medium text-primary">
            Back to sign in
          </Link>
        </form>
      )}
    </Card>
  );
}
