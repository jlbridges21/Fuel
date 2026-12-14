"use client";
import { Bell, ChevronRight, History, Plug, SlidersHorizontal, Users } from "lucide-react";
import Link from "next/link";
import { useOps } from "@/components/ops/context";
import { OpsPageHeader } from "@/components/ops/ui";

const SECTIONS = [
  { href: "/settings/notifications", icon: Bell, title: "My notifications", body: "Your digest frequency and alerts.", ownerOnly: false },
  { href: "/settings/integrations", icon: Plug, title: "Integrations", body: "Resend, RevenueCat, push and scheduled jobs: what's set up and when each last ran.", ownerOnly: true },
  { href: "/settings/defaults", icon: SlidersHorizontal, title: "Sending & billing defaults", body: "Frequency caps, quiet hours, conversion window, store fees and alert thresholds.", ownerOnly: true },
  { href: "/settings/team", icon: Users, title: "Team & roles", body: "Owners and staff: invite people and change roles.", ownerOnly: true },
  { href: "/settings/audit", icon: History, title: "Audit log", body: "Every change made in the admin, by whom and when.", ownerOnly: true },
];

export default function SettingsPage() {
  const { isOwner } = useOps();
  return (
    <>
      <OpsPageHeader title="Settings" description={isOwner ? undefined : "Owners manage the rest of the settings."} />
      <div className="grid gap-3 md:grid-cols-2">
        {SECTIONS.filter((s) => isOwner || !s.ownerOnly).map((s) => (
          <Link key={s.href} href={s.href} className="flex items-center gap-4 rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow)] hover:bg-muted/50">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary dark:text-primary-bright">
              <s.icon className="h-5 w-5" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{s.title}</div>
              <div className="text-sm text-fg-muted">{s.body}</div>
            </div>
            <ChevronRight className="h-4 w-4 text-fg-subtle" aria-hidden />
          </Link>
        ))}
      </div>
    </>
  );
}
