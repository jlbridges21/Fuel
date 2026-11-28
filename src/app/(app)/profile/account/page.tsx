"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input, PageHeader, Section, Skeleton } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/api";
import { useMe } from "@/lib/client/hooks";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function AccountPage() {
  const me = useMe();
  const qc = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState<string | null>(null);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [del, setDel] = useState({ password: "", confirm: "" });
  if (!me.data) return <Skeleton className="m-4 h-64" />;
  const p = me.data.profile;

  const saveName = async () => {
    setBusy("name");
    try {
      await api("/api/me", { method: "PATCH", json: { display_name: (name ?? "").trim() } });
      qc.invalidateQueries({ queryKey: ["me"] });
      setName(null);
      toast.success("Name updated");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  const changePassword = async () => {
    if (pw.next.length < 8) return toast.error("Use at least 8 characters.");
    if (pw.next !== pw.confirm) return toast.error("New passwords don't match.");
    setBusy("pw");
    const sb = supabaseBrowser();
    // Re-authenticate first (recent authentication).
    const { error: authErr } = await sb.auth.signInWithPassword({ email: p.email, password: pw.current });
    if (authErr) {
      setBusy(null);
      return toast.error("Current password is incorrect.");
    }
    const { error } = await sb.auth.updateUser({ password: pw.next });
    setBusy(null);
    if (error) return toast.error(error.message);
    setPw({ current: "", next: "", confirm: "" });
    toast.success("Password changed");
  };

  const deleteAccount = async () => {
    setBusy("del");
    try {
      await api("/api/account", { method: "DELETE", json: del });
      await supabaseBrowser().auth.signOut().catch(() => undefined);
      qc.clear();
      router.replace("/login");
    } catch (e) {
      toast.error(errorMessage(e));
    }
    setBusy(null);
  };

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Account" back="/profile" />
      <div className="space-y-5 px-4 pb-8">
        <Section title="Profile">
          <Card className="space-y-3 p-4">
            <Field label="Name" htmlFor="acc-name">
              <Input id="acc-name" value={name ?? p.display_name ?? ""} onChange={(e) => setName(e.target.value)} maxLength={60} />
            </Field>
            {name !== null && name.trim() && (
              <Button size="sm" onClick={saveName} loading={busy === "name"}>
                Save name
              </Button>
            )}
            <Field label="Email">
              <Input value={p.email} disabled />
            </Field>
          </Card>
        </Section>
        <Section title="Change password">
          <Card className="space-y-3 p-4">
            <Input type="password" autoComplete="current-password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} aria-label="Current password" />
            <Input type="password" autoComplete="new-password" placeholder="New password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} aria-label="New password" />
            <Input type="password" autoComplete="new-password" placeholder="Confirm new password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} aria-label="Confirm new password" />
            <Button onClick={changePassword} loading={busy === "pw"} disabled={!pw.current || !pw.next}>
              Update password
            </Button>
          </Card>
        </Section>
        <Section title="Danger zone">
          <Card className="space-y-2 p-4">
            <p className="text-sm text-fg-muted">Permanently delete your account, meals, photos, progress data and conversations. This cannot be undone.</p>
            <Button variant="danger" onClick={() => setDelOpen(true)} disabled={p.role === "super_admin"}>
              Delete my account
            </Button>
            {p.role === "super_admin" && <p className="text-xs text-fg-subtle">The administrator account can&apos;t be deleted here (see README).</p>}
          </Card>
        </Section>
      </div>
      <Sheet open={delOpen} onOpenChange={setDelOpen} title="Delete account?" description="Everything will be permanently erased.">
        <div className="space-y-3">
          <Input type="password" placeholder="Your password" value={del.password} onChange={(e) => setDel({ ...del, password: e.target.value })} aria-label="Password" />
          <Input placeholder='Type "DELETE" to confirm' value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} aria-label="Confirmation" autoCapitalize="characters" />
          <Button variant="danger" className="w-full" disabled={del.confirm !== "DELETE" || !del.password} loading={busy === "del"} onClick={deleteAccount}>
            Permanently delete
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
