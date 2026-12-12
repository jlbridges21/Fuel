"use client";
import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { SITE_URL } from "@/lib/site/config";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (!agreed) return setError("Please confirm you're 18 or older and agree to the Terms and Privacy Policy.");
    setLoading(true);
    const clean = email.trim().toLowerCase();
    try {
      const pre = await fetch("/api/auth/precheck", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: clean }) });
      const preData = await pre.json().catch(() => ({}));
      if (!pre.ok) throw new Error(preData.error ?? "Please try again.");
      const { data, error } = await supabaseBrowser().auth.signUp({
        email: clean,
        password,
        options: { data: { display_name: name.trim(), age_confirmed: true, terms_accepted_at: new Date().toISOString(), terms_version: "1.0" }, emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      if (data.session) {
        router.replace("/onboarding");
        router.refresh();
      } else setSent(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(/already registered/i.test(msg) ? "An account with this email already exists. Try signing in." : /weak|password|too many/i.test(msg) ? msg : "Couldn't create your account. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (sent)
    return (
      <Card className="p-6 text-center">
        <MailCheck className="mx-auto h-10 w-10 text-primary" />
        <h1 className="font-display mt-3 text-xl font-bold">Check your email</h1>
        <p className="mt-2 text-sm text-fg-muted">We sent a confirmation link to {email}. Open it on this device to finish setting up Point & Eat.</p>
        <Link href="/login" className="mt-4 inline-block font-semibold text-primary">
          Back to sign in
        </Link>
      </Card>
    );

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h1 className="font-display text-xl font-bold">Start your free trial</h1>
          <p className="text-sm text-fg-muted">50 free scans. No payment needed.</p>
        </div>
        <Field label="First name" htmlFor="name">
          <Input id="name" autoComplete="given-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 8 characters">
          <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <label className="flex items-start gap-3 text-sm text-fg-muted">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--primary)]" data-testid="signup-agree" />
          <span>
            I&apos;m 18 or older and agree to the{" "}
            <a href={`${SITE_URL}/terms`} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
              Terms
            </a>{" "}
            and{" "}
            <a href={`${SITE_URL}/privacy`} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
              Privacy Policy
            </a>
            .
          </span>
        </label>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          Create free account
        </Button>
        <p className="text-center text-sm text-fg-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-primary">
            Sign in
          </Link>
        </p>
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
