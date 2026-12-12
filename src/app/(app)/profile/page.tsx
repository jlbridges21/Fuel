"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Brain, Dumbbell, Inbox, MessageSquare, Watch, ChevronRight, HelpCircle, LogOut, Settings2, Shield, ShieldCheck, Target, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { Card, ListRow, PageHeader, Section, Skeleton } from "@/components/ui/primitives";
import { useMe } from "@/lib/client/hooks";
import { supabaseBrowser } from "@/lib/supabase/client";
import { targetsForDate } from "@/lib/nutrition/goals";
import { todayIn } from "@/lib/dates";
import { GOAL_INFO, type Goal } from "@/lib/nutrition/targets";

const chev = <ChevronRight className="h-4 w-4 text-fg-subtle" />;

export default function ProfilePage() {
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  if (!me.data) return <Skeleton className="m-4 h-64" />;
  const { profile, health, goals } = me.data;
  const t = targetsForDate(goals, todayIn(profile.timezone));

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Profile" />
      <div className="space-y-5 px-4">
        <Card className="flex items-center gap-4 p-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-xl font-bold text-white">{(profile.display_name ?? profile.email).charAt(0).toUpperCase()}</span>
          <div className="min-w-0">
            <div className="truncate text-lg font-bold">{profile.display_name ?? "Point & Eat user"}</div>
            <div className="truncate text-sm text-fg-muted">{profile.email}</div>
            {health?.goal && <div className="text-xs text-primary dark:text-primary-bright">{GOAL_INFO[health.goal as Goal]?.label}</div>}
          </div>
        </Card>

        <Section title="Nutrition">
          <Card className="divide-y divide-line overflow-hidden">
            <ListRow href="/profile/goals" icon={<Target className="h-5 w-5" />} title="Goals & targets" subtitle={t ? `${Math.round(t.calories)} cal · ${Math.round(t.protein_g)}P / ${Math.round(t.carbs_g)}C / ${Math.round(t.fat_g)}F` : "Not set"} right={chev} />
            <ListRow href="/profile/training" icon={<Dumbbell className="h-5 w-5" />} title="Training plan" subtitle="Runna plan and lifting days · carbs & protein" right={chev} />
            <ListRow href="/profile/integrations" icon={<Watch className="h-5 w-5" />} title="Integrations & activity" subtitle="Garmin, Apple Health, workouts, goal adjustments" right={chev} />
            <ListRow href="/profile/food-memory" icon={<Brain className="h-5 w-5" />} title="Food memory" subtitle="Brands, habits and preferences the AI uses" right={chev} />
          </Card>
        </Section>

        <Section title="App">
          <Card className="divide-y divide-line overflow-hidden">
            <ListRow href="/profile/preferences" icon={<Settings2 className="h-5 w-5" />} title="Preferences" subtitle="Theme, units, time zone, display" right={chev} />
            <ListRow href="/profile/notifications" icon={<Bell className="h-5 w-5" />} title="Reminders" right={chev} />
            <ListRow href="/profile/privacy" icon={<Shield className="h-5 w-5" />} title="Privacy & data" subtitle="Export, photos, history" right={chev} />
            <ListRow href="/profile/help" icon={<HelpCircle className="h-5 w-5" />} title="Help & about" right={chev} />
            <ListRow href="/profile/feedback" icon={<MessageSquare className="h-5 w-5" />} title="Send feedback" subtitle="Questions, bugs and ideas — straight to the Point & Eat team" right={chev} />
          </Card>
        </Section>

        <Section title="Account">
          <Card className="divide-y divide-line overflow-hidden">
            <ListRow href="/profile/account" icon={<UserRound className="h-5 w-5" />} title="Account" subtitle="Name, password, delete account" right={chev} />
            {profile.role === "super_admin" && (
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
            {profile.role === "super_admin" && <ListRow href="/admin" icon={<ShieldCheck className="h-5 w-5" />} title="Administration" subtitle="Users, AI costs, settings" right={chev} />}
            <ListRow
              icon={<LogOut className="h-5 w-5" />}
              title="Sign out"
              danger
              onClick={async () => {
                await supabaseBrowser().auth.signOut();
                qc.clear();
                try {
                  sessionStorage.clear();
                } catch {
                  /* ignore */
                }
                router.replace("/login");
                router.refresh();
              }}
            />
          </Card>
        </Section>
      </div>
    </div>
  );
}
