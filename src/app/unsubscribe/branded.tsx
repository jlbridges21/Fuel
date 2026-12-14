import type { ReactNode } from "react";

/** Plain branded page shell for email links (unsubscribe, cancellation survey). No app chrome. */
export function BrandedCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-bg px-4 py-10">
      <div className="mb-6 flex items-center gap-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={36} height={36} className="rounded-[9px]" />
        <span className="font-display text-lg font-extrabold italic text-primary">Point &amp; Eat</span>
      </div>
      <section className="w-full max-w-md rounded-2xl border border-line bg-card p-6 shadow-[var(--shadow)]">
        <h1 className="font-display text-xl font-bold">{title}</h1>
        <div className="mt-3 space-y-3 text-sm text-fg-muted">{children}</div>
      </section>
    </main>
  );
}
