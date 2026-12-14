"use client";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useOps, useOpsQuery } from "@/components/ops/context";
import { ConfirmDialog, DataTable, ErrorNote, OpsPageHeader, OwnerOnly, Panel } from "@/components/ops/ui";
import { Button, Field, Input, Select, Skeleton, Switch, Tag } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { fmtDate } from "@/lib/ops/format";

interface Member {
  id: string;
  email: string;
  display_name: string | null;
  role: "staff" | "super_admin";
  status: string;
  created_at: string;
}
interface Invite {
  email: string;
  grant_role: string;
  invited_at: string | null;
}

const ROLE_LABEL = { super_admin: "Owner", staff: "Staff", user: "Not on team" } as const;

export default function TeamPage() {
  const { me } = useOps();
  const qc = useQueryClient();
  const q = useOpsQuery<{ members: Member[]; invitations: Invite[] }>(["team"], "/api/ops/team");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"staff" | "super_admin">("staff");
  const [sendInvite, setSendInvite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ member: Member; role: "user" | "staff" | "super_admin" } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["ops", "team"] });

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ existing: boolean; invited?: boolean }>("/api/ops/team", { method: "POST", json: { email, role, sendInvite } });
      toast.success(r.existing ? `${email} is now ${ROLE_LABEL[role]}` : r.invited ? `Invitation sent to ${email}` : `${email} will get ${ROLE_LABEL[role]} access when they sign up`);
      setEmail("");
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await api("/api/ops/team", { method: "PATCH", json: { user_id: pending.member.id, role: pending.role } });
      toast.success("Role updated");
      setPending(null);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (inviteEmail: string) => {
    try {
      await api("/api/ops/team", { method: "DELETE", json: { email: inviteEmail } });
      toast.success("Invitation withdrawn");
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <OwnerOnly what="team settings">
      <OpsPageHeader title="Team & roles" description="Owners can do everything. Staff can see dashboards and users, answer support, resend account emails and unsubscribe people — but can't change plans, automations, exports or settings." />
      {q.error && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Members" className="lg:col-span-2" bodyClassName="p-0">
          {q.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : (
            <DataTable
              rows={q.data?.members ?? []}
              rowKey={(m) => m.id}
              columns={[
                { key: "email", header: "Person", render: (m) => (<Link href={`/users/${m.id}`} className="hover:underline"><div className="font-medium">{m.display_name || m.email}</div>{m.display_name && <div className="text-xs text-fg-muted">{m.email}</div>}</Link>) },
                { key: "role", header: "Role", render: (m) => <Tag tone={m.role === "super_admin" ? "primary" : "neutral"}>{ROLE_LABEL[m.role]}</Tag> },
                { key: "created_at", header: "Joined", render: (m) => fmtDate(m.created_at) },
                {
                  key: "actions",
                  header: "",
                  render: (m) =>
                    m.id === me.id ? (
                      <span className="text-xs text-fg-subtle">You</span>
                    ) : (
                      <Select aria-label={`Change role for ${m.email}`} className="h-8 w-auto rounded-lg py-0 text-xs" value={m.role} onChange={(e) => setPending({ member: m, role: e.target.value as "user" | "staff" | "super_admin" })}>
                        <option value="super_admin">Owner</option>
                        <option value="staff">Staff</option>
                        <option value="user">Remove from team</option>
                      </Select>
                    ),
                },
              ]}
            />
          )}
        </Panel>
        <Panel title="Invite someone">
          <form onSubmit={invite} className="space-y-3">
            <Field label="Email" htmlFor="invite-email">
              <Input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Role" htmlFor="invite-role">
              <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as "staff" | "super_admin")}>
                <option value="staff">Staff</option>
                <option value="super_admin">Owner</option>
              </Select>
            </Field>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span id="send-invite-label">Email them an invitation (new accounts only)</span>
              <Switch id="send-invite" label="Email them an invitation" checked={sendInvite} onChange={setSendInvite} />
            </div>
            <Button type="submit" size="sm" className="w-full" loading={busy}>
              Add to team
            </Button>
          </form>
          {(q.data?.invitations.length ?? 0) > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <div className="mb-2 text-xs font-semibold text-fg-muted">Waiting to sign up</div>
              <ul className="space-y-2 text-sm">
                {q.data!.invitations.map((i) => (
                  <li key={i.email} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {i.email} <Tag>{ROLE_LABEL[i.grant_role as keyof typeof ROLE_LABEL] ?? i.grant_role}</Tag>
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => withdraw(i.email)}>
                      Withdraw
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>
      <ConfirmDialog
        open={pending !== null}
        title={pending?.role === "user" ? `Remove ${pending.member.email} from the team?` : `Make ${pending?.member.email} ${pending ? ROLE_LABEL[pending.role] : ""}?`}
        body={pending?.role === "super_admin" ? "Owners can change billing, automations, exports and settings." : pending?.role === "user" ? "They lose access to the admin immediately." : "Staff can view dashboards and users and handle support."}
        confirmLabel="Change role"
        danger={pending?.role === "user"}
        loading={busy}
        onConfirm={changeRole}
        onClose={() => setPending(null)}
      />
    </OwnerOnly>
  );
}
