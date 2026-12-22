"use client";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { AppleButton, OrDivider } from "@/components/auth/apple-button";
import { CodeForm } from "@/components/auth/code-form";
import { NATIVE } from "@/lib/native/flag";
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
  const [codeFor, setCodeFor] = useState<{ email: string; sentAt: number } | null>(null);
  const [error, setError] = useState<string | null>(params.get("error") === "link" ? "That link is invalid or has expired. Please try again." : null);

  const goIn = () => {
    const next = params.get("next");
    router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    if (!NATIVE) router.refresh();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const clean = email.trim().toLowerCase();
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: clean, password });
    if (error) {
      if (error.code === "email_not_confirmed" || /not confirmed/i.test(error.message)) {
        // Signed up but never entered the code: send a fresh one and finish here.
        await supabaseBrowser().auth.resend({ type: "signup", email: clean });
        setLoading(false);
        return setCodeFor({ email: clean, sentAt: Date.now() });
      }
      setLoading(false);
      if (isAuthRetryableFetchError(error)) setError("Couldn't reach Point & Eat. Check your connection and try again.");
      else if (/banned/i.test(error.message)) setError("This account has been disabled. Contact the administrator.");
      else setError("Incorrect email or password.");
      return;
    }
    goIn();
  };

  if (codeFor)
    return (
      <Card className="p-5">
        <CodeForm email={codeFor.email} purpose="signup" sentAt={codeFor.sentAt} onVerified={goIn} onBack={() => setCodeFor(null)} />
      </Card>
    );

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <h1 className="font-display text-xl font-bold">Welcome back</h1>
        <AppleButton label="Sign in with Apple" onError={setError} />
        <OrDivider />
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
