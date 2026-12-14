import type { Metadata } from "next";

/**
 * admin.pointandeat.com — the founder/staff platform. The proxy rewrites that
 * host's requests to these routes (/users → /ops/users); links inside use the
 * host-relative paths without /ops.
 */
export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · Point & Eat Admin" },
  robots: { index: false, follow: false, nocache: true },
};

export default function OpsRootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
