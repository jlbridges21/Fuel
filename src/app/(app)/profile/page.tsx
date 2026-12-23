"use client";
import { Bell, Brain, CreditCard, Dumbbell, Inbox, MessageSquare, Watch, ChevronRight, HelpCircle, LogOut, Settings2, Shield, ShieldCheck, Target, UserRound } from "lucide-react";
import { PlateRings } from "@/components/home/brand-header";
import { Card, ListRow, PageHeader, Section, Skeleton } from "@/components/ui/primitives";
import { useMe } from "@/lib/client/hooks";
import { useSignOut } from "@/lib/client/sign-out";
import { NATIVE } from "@/lib/native/flag";
import { targetsForDate } from "@/lib/nutrition/goals";
import { todayIn } from "@/lib/dates";
import { GOAL_INFO, type Goal } from "@/lib/nutrition/targets";

const PLAN_LABEL = { trial: "Free trial", monthly: "Monthly plan", annual: "Annual plan", comp: "Full access" } as const;

const chev = <ChevronRight className="h-4 w-4 text-fg-subtle" />;

export default function ProfilePage() {
  const me = useMe();
  const signOut = useSignOut();
  if (!me.data) return <Skeleton className="m-4 h-64" />;
  const { profile, health, goals } = me.data;
  const t = targetsForDate(goals, todayIn(profile.timezone));

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Profile" />
      <div className="space-y-5 px-4">
        <div className="brand-gradient relative flex items-center gap-4 overflow-hidden rounded-[var(--radius-card)] p-5 text-white shadow-[0_12px_28px_-12px_rgb(0_102_245/0.55)]">
          <PlateRings className="absolute -right-12 -top-12 h-44 w-44 text-white/10" />
          <span className="font-display relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/15 text-2xl font-bold ring-2 ring-white/30">{(profile.display_name ?? profile.email).charAt(0).toUpperCase()}</span>
          <div className="relative min-w-0">
            <div className="font-display truncate text-xl font-bold">{profile.display_name ?? "Point & Eat user"}</div>
            <div className="truncate text-sm text-white/75">{profile.email}</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {health?.goal && <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold">{GOAL_INFO[health.goal as Goal]?.label}</span>}
              {me.data.plan && (
                <span className="inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold" data-testid="plan-chip">
                  {me.data.plan.remaining !== null ? `Free trial · ${me.data.plan.remaining} of ${me.data.plan.limit} scans left` : PLAN_LABEL[me.data.plan.plan]}
                </span>
              )}
            </div>
          </div>
        </div>

        <Section title="Nutrition">
          <Card className="divide-y divide-line overflow-hidden">
            <ListRow href="/profile/goals" icon={<Target className="h-5 w-5" />} title="Goals & targets" subtitle={t ? `${Math.round(t.calories)} cal · ${Math.round(t.protein_g)}P / ${Math.round(t.carbs_g)}C / ${Math.round(t.fat_g)}F` : "Not set"} right={chev} />
            <ListRow href="/profile/training" icon={<Dumbbell className="h-5 w-5" />} title="Training plan" subtitle="Runna plan and lifting days · carbs & protein" right={chev} />
            <ListRow href="/profile/integrations" icon={<Watch className="h-5 w-5" />} title="Integrations & activity" subtitle={NATIVE ? "Apple Health, Garmin, Strava, goal adjustments" : "Garmin, Apple Health, workouts, goal adjustments"} right={chev} />
            <ListRow href="/profile/food-memory" icon={<Brain className="h-5 w-5" />} title="Food memory" subtitle="Brands, habits and preferences the AI uses" right={chev} />
          </Card>
        </Section>

        <Section title="App">
          <Card className="divide-y divide-line overflow-hidden">
            <ListRow href="/profile/preferences" icon={<Settings2 className="h-5 w-5" />} title="Preferences" subtitle="Theme, units, time zone, display" right={chev} />
            <ListRow href="/profile/notifications" icon={<Bell className="h-5 w-5" />} title="Reminders" right={chev} />
            <ListRow href="/profile/privacy" icon={<Shield className="h-5 w-5" />} title="Privacy & data" subtitle="AI permission, export, photos" right={chev} />
            <ListRow href="/profile/help" icon={<HelpCircle className="h-5 w-5" />} title="Help & about" right={chev} />
            <ListRow href="/profile/feedback" icon={<MessageSquare className="h-5 w-5" />} title="Send feedback" subtitle="Questions, bugs and ideas — straight to the Point & Eat team" right={chev} />
          </Card>
        </Section>

        <Section title="Account">
          <Card className="divide-y divide-line overflow-hidden">
            {me.data.plan && (
              <ListRow
                href="/profile/plan"
                icon={<CreditCard className="h-5 w-5" />}
                title="Plan"
                subtitle={me.data.plan.remaining !== null ? `Free trial · ${me.data.plan.remaining} ${me.data.plan.remaining === 1 ? "scan" : "scans"} left` : PLAN_LABEL[me.data.plan.plan]}
                right={chev}
              />
            )}
            <ListRow href="/profile/account" icon={<UserRound className="h-5 w-5" />} title="Account" subtitle="Name, sign-in, delete account" right={chev} />
            {!NATIVE && profile.role === "super_admin" && (
              <ListRow
                href="/profile/support"
                icon={<Inbox className="h-5 w-5" />}
                title="Support inbox"
                subtitle="Feedback and questions from users"
                right={
                  <span className="flex items-center gap-2">
                    {(me.data.supportUnread ?? 0) > 0 && (
                      <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-bold text-white" data-testid="support-unread">
                        {me.data.supportUnread}
                      </span>
                    )}
                    {chev}
                  </span>
                }
              />
            )}
            {!NATIVE && profile.role === "super_admin" && <ListRow href="/admin" icon={<ShieldCheck className="h-5 w-5" />} title="Administration" subtitle="Users, AI costs, settings" right={chev} />}
            <ListRow
              icon={<LogOut className="h-5 w-5" />}
              title="Sign out"
              danger
              onClick={() => void signOut()}
            />
          </Card>
        </Section>
      </div>
    </div>
  );
}
