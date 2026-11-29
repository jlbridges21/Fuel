"use client";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { AppSwitcher } from "./app-switcher";

/** Top-level Fuel Run tab header: tappable logo (app switcher) + subtitle + actions. */
export function RunHeader({ subtitle, right, children }: { subtitle?: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <header className="no-print pt-safe sticky top-0 z-20 bg-bg/90 px-4 backdrop-blur-xl">
      <AppSwitcher current="run" subtitle={subtitle} right={right} />
      {children}
    </header>
  );
}

/** Sub-page header with back navigation (keeps the orange accent). */
export function RunSubHeader({ title, subtitle, back, right }: { title: string; subtitle?: ReactNode; back?: string; right?: ReactNode }) {
  const router = useRouter();
  const btn = "-ml-2 flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted";
  return (
    <header className="no-print pt-safe sticky top-0 z-20 bg-bg/90 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-4">
        {back ? (
          <Link href={back} className={btn} aria-label="Back">
            <ChevronLeft className="h-6 w-6" />
          </Link>
        ) : (
          <button onClick={() => (window.history.length > 1 ? router.back() : router.push("/run"))} className={btn} aria-label="Back">
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="-mt-0.5 truncate text-xs text-fg-muted">{subtitle}</p>}
        </div>
        {right}
      </div>
    </header>
  );
}
