"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { NATIVE } from "@/lib/native/flag";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Set a new password (after a reset code, or an older reset or invitation link). */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("Passwords don't match.");
    setLoading(true);
    const { error } = await supabaseBrowser().auth.updateUser({ password });
    setLoading(false);
    if (error) return setError(/session/i.test(error.message) ? "This has expired. Go back to sign-in and choose Forgot password again." : error.message);
    router.replace("/");
    if (!NATIVE) router.refresh();
  };

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4">
        <h1 className="font-display text-xl font-bold">Choose a new password</h1>
        <Field label="New password" htmlFor="pw">
          <Input id="pw" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Confirm password" htmlFor="pw2">
          <Input id="pw2" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full" loading={loading}>
          Save password
        </Button>
      </form>
    </Card>
  );
}
