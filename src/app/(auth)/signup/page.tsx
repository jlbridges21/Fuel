"use client";
import { AgreeCheckbox } from "@/components/auth/agree";
import { AppleButton, OrDivider } from "@/components/auth/apple-button";
import { CodeForm } from "@/components/auth/code-form";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/client/http";
import { TERMS_VERSION } from "@/lib/consent-info";
import { NATIVE } from "@/lib/native/flag";
import { supabaseBrowser } from "@/lib/supabase/client";

const EXISTS = "An account with this email already exists. Sign in instead, or reset your password.";

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const cleanEmail = email.trim().toLowerCase();

  const goIn = () => {
    router.replace("/onboarding");
    if (!NATIVE) router.refresh();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (!agreed) return setError("Please confirm you're 18 or older and agree to the Terms and Privacy Policy.");
    setLoading(true);
    try {
      const pre = await apiFetch("/api/auth/precheck", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: cleanEmail }) });
      const preData = await pre.json().catch(() => ({}));
      if (!pre.ok) throw new Error(preData.error ?? "Please try again.");
      const { data, error } = await supabaseBrowser().auth.signUp({
        email: cleanEmail,
        password,
        options: { data: { display_name: name.trim(), age_confirmed: true, terms_accepted_at: new Date().toISOString(), terms_version: TERMS_VERSION } },
      });
      if (error) throw error;
      if (data.session) return goIn();
      // Supabase answers this way, without an error, when the email already has an account.
      if (data.user && !data.user.identities?.length) return setError(EXISTS);
      setSentAt(Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(/already registered/i.test(msg) ? EXISTS : /weak|password|too many/i.test(msg) ? msg : "Couldn't create your account. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (sentAt)
    return (
      <Card className="p-5">
        <CodeForm email={cleanEmail} purpose="signup" sentAt={sentAt} onVerified={goIn} onBack={() => setSentAt(null)} />
      </Card>
    );

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h1 className="font-display text-xl font-bold">Start your free trial</h1>
          <p className="text-sm text-fg-muted">50 free scans. No payment needed.</p>
        </div>
        <AppleButton label="Sign up with Apple" onError={setError} />
        <OrDivider />
        <Field label="First name" htmlFor="name">
          <Input id="name" autoComplete="given-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="password" hint="At least 8 characters">
          <Input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <AgreeCheckbox checked={agreed} onChange={setAgreed} />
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
