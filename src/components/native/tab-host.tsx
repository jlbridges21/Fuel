"use client";
import { Activity, useEffect, useState, type ComponentType, type ReactNode } from "react";
import HomePage from "@/app/(app)/page";
import CoachPage from "@/app/(app)/coach/page";
import ProfilePage from "@/app/(app)/profile/page";
import ProgressPage from "@/app/(app)/progress/page";
import { TAB_PATHS } from "@/lib/native/shell";

const PAGES: Record<string, ComponentType> = { "/": HomePage, "/progress": ProgressPage, "/coach": CoachPage, "/profile": ProfilePage };

/**
 * Keeps the four tabs alive in the iPhone app, so each one is exactly as it was
 * left: scroll position, open sections, half-typed messages. A hidden tab's
 * effects (timers, listeners, requests) are paused by React.
 */
export function TabHost({ path, children }: { path: string; children: ReactNode }) {
  const [opened, setOpened] = useState<string[]>([]);
  const active = path in PAGES ? path : null;
  useEffect(() => {
    // Prepare the others once the first screen has settled, so the first tap on a tab is instant too.
    const t = setTimeout(() => setOpened(TAB_PATHS), 1500);
    return () => clearTimeout(t);
  }, []);
  if (active && !opened.includes(active)) setOpened([...opened, active]);
  return (
    <>
      {TAB_PATHS.filter((p) => p === active || opened.includes(p)).map((p) => {
        const Page = PAGES[p];
        return (
          <Activity key={p} mode={p === active ? "visible" : "hidden"}>
            <Page />
          </Activity>
        );
      })}
      {active ? null : children}
    </>
  );
}
