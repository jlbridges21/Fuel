"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, Field, Input, Segmented } from "@/components/ui/primitives";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Sign-in for admin.pointandeat.com (session cookies are per host). */
function AdminLogin() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"password" | "link">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error") === "link" ? "That link is invalid or has expired. Please try again." : null);
  const next = (() => {
    const n = params.get("next");
    return n && n.startsWith("/") && !n.startsWith("//") ? n : "/";
  })();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const sb = supabaseBrowser();
    if (mode === "password") {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) {
        setLoading(false);
        setError(/banned/i.test(error.message) ? "This account has been disabled." : "Incorrect email or password.");
        return;
      }
      router.replace(next);
      router.refresh();
      return;
    }
    const { error } = await sb.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    setLoading(false);
    if (error) setError("Couldn't send the link. Check the address and try again.");
    else setSent(true);
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-6 text-fg">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand icon */}
          <img src="/icons/favicon.svg" alt="" className="h-8 w-8" />
          <span className="font-display text-xl font-bold italic">Point &amp; Eat</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-fg-muted">Admin</span>
        </div>
        <div className="rounded-2xl border border-line bg-card p-6 shadow-[var(--shadow)]">
          <h1 className="text-lg font-semibold">Sign in to the admin</h1>
          <p className="mt-1 text-sm text-fg-muted">For Point &amp; Eat owners and staff.</p>
          <Segmented
            className="mt-4"
            size="sm"
            value={mode}
            onChange={(v) => {
              setMode(v);
              setSent(false);
              setError(null);
            }}
            options={[
              { value: "password", label: "Password" },
              { value: "link", label: "Email me a link" },
            ]}
          />
          {sent ? (
            <p className="mt-5 rounded-xl bg-success/10 p-3 text-sm" role="status">
              Check {email} for a sign-in link. It opens the admin directly.
            </p>
          ) : (
            <form onSubmit={submit} className="mt-4 space-y-4">
              <Field label="Email" htmlFor="email">
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              {mode === "password" && (
                <Field label="Password" htmlFor="password">
                  <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
              )}
              {error && (
                <p className="text-sm text-danger" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" loading={loading}>
                {mode === "password" ? "Sign in" : "Send sign-in link"}
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense>
      <AdminLogin />
    </Suspense>
  );
}
