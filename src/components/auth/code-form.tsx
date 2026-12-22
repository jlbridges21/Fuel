"use client";
import type { AuthError } from "@supabase/supabase-js";
import { MailCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/primitives";
import { supabaseBrowser } from "@/lib/supabase/client";
import { authCodeError, cleanCode, CODE_LENGTH, RESEND_SECONDS } from "@/lib/client/auth-code";

/**
 * Enter the 6-digit code from the email. One text field (not six boxes), so
 * iPhone AutoFill from Mail, paste, and VoiceOver all work normally.
 */
export function CodeForm({ email, purpose, sentAt: initialSentAt, onVerified, onBack }: { email: string; purpose: "signup" | "recovery"; sentAt: number | null; onVerified: () => void | Promise<void>; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState(initialSentAt);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const checking = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const wait = sentAt ? Math.max(0, Math.ceil((sentAt + RESEND_SECONDS * 1000 - now) / 1000)) : 0;

  const verify = async (value: string) => {
    if (checking.current) return; // autofill and the button can both fire
    checking.current = true;
    setBusy(true);
    setError(null);
    setNote(null);
    let err: AuthError | null = null;
    try {
      ({ error: err } = await supabaseBrowser().auth.verifyOtp({ email, token: value, type: purpose === "signup" ? "email" : "recovery" }));
      if (!err) await onVerified();
    } catch {
      setError("Something went wrong. Please try again.");
    }
    if (err) {
      setError(authCodeError(err, sentAt));
      setCode("");
    }
    checking.current = false;
    setBusy(false);
  };

  const change = (raw: string) => {
    const next = cleanCode(raw);
    setCode(next);
    if (next.length === CODE_LENGTH && next !== code) void verify(next);
  };

  const resend = async () => {
    setResending(true);
    setError(null);
    setNote(null);
    const auth = supabaseBrowser().auth;
    const { error: err } = purpose === "signup" ? await auth.resend({ type: "signup", email }) : await auth.resetPasswordForEmail(email);
    setResending(false);
    if (err) setError(err.status === 429 ? "Please wait a minute before asking for another code." : "Couldn't send a new code. Check your connection and try again.");
    else setNote("New code sent. Only the newest code works.");
    if (!err || err.status === 429) setSentAt(Date.now());
    setCode("");
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === CODE_LENGTH) void verify(code);
        else setError(`Enter the ${CODE_LENGTH}-digit code from the email.`);
      }}
    >
      <div className="text-center">
        <MailCheck className="mx-auto h-10 w-10 text-primary" />
        <h1 className="font-display mt-3 text-xl font-bold">Enter your code</h1>
        <p className="mt-1 text-sm text-fg-muted">
          {purpose === "signup" ? (
            <>
              We emailed a 6-digit code to <b className="text-fg">{email}</b>.
            </>
          ) : (
            <>
              If <b className="text-fg">{email}</b> has an account, we emailed it a 6-digit code.
            </>
          )}
        </p>
      </div>
      <input
        id="code"
        name="code"
        aria-label="6-digit code"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "code-error" : undefined}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        enterKeyHint="done"
        placeholder="000000"
        value={code}
        onChange={(e) => change(e.target.value)}
        className="tabular h-16 w-full rounded-2xl border border-line bg-card text-center text-3xl font-bold tracking-[0.35em] outline-none placeholder:text-fg-subtle/40 focus:border-primary"
      />
      {error && (
        <p id="code-error" className="text-center text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className="text-center text-sm text-success" role="status">
          {note}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" loading={busy}>
        Continue
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" onClick={onBack} className="py-1 font-medium text-primary">
          Use a different email
        </button>
        <button type="button" onClick={resend} disabled={wait > 0 || resending} className="py-1 font-medium text-primary disabled:text-fg-subtle">
          {wait > 0 ? `New code in ${wait}s` : "Send a new code"}
        </button>
      </div>
      <p className="text-center text-xs text-fg-subtle">Codes work for 1 hour. If you don&apos;t see the email, check your spam folder.</p>
    </form>
  );
}
