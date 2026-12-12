"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { supabaseBrowser } from "@/lib/supabase/client";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error") === "link" ? "That link is invalid or has expired. Please try again." : null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) {
      setLoading(false);
      if (/confirm/i.test(error.message)) setError("Please confirm your email first — check your inbox for the link.");
      else if (/banned/i.test(error.message)) setError("This account has been disabled. Contact the administrator.");
      else setError("Incorrect email or password.");
      return;
    }
    const next = params.get("next");
    router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    router.refresh();
  };

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <h1 className="font-display text-xl font-bold">Welcome back</h1>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          Sign in
        </Button>
        <div className="flex justify-between text-sm">
          <Link href="/forgot-password" className="font-medium text-primary">
            Forgot password?
          </Link>
          <Link href="/signup" className="font-medium text-primary">
            Create account
          </Link>
        </div>
      </form>
      <p className="mt-4 flex justify-center gap-4 text-center text-xs text-fg-subtle">
        <Link href="/privacy" className="underline">
          Privacy policy
        </Link>
        <Link href="/support" className="underline">
          Support
        </Link>
      </p>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
