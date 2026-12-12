export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-8 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/mark.png" alt="" width={64} height={64} />
      <h1 className="font-display text-xl font-bold">You&apos;re offline</h1>
      <p className="max-w-xs text-sm text-fg-muted">Point & Eat needs an internet connection to load your data and analyze meals. Reconnect and try again.</p>
      {/* Plain anchor on purpose: this page is served from the service-worker cache while offline. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="mt-2 rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-white">
        Retry
      </a>
    </div>
  );
}
