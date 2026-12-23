import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import localFont from "next/font/local";
import { Providers } from "@/components/providers";
import "./globals.css";

// Rubik italic, the typeface of the Point & Eat wordmark, for display numbers and titles (SIL OFL).
const rubik = localFont({
  src: [
    { path: "./fonts/Rubik-BoldItalic.ttf", weight: "700", style: "italic" },
    { path: "./fonts/Rubik-ExtraBoldItalic.ttf", weight: "800", style: "italic" },
  ],
  variable: "--font-rubik",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  openGraph: {
    type: "website",
    siteName: "Point & Eat",
    title: "Point & Eat",
    description: "Point at your plate to estimate calories and macros from a photo.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Point & Eat" }],
  },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
  title: { default: "Point & Eat", template: "%s · Point & Eat" },
  description: "Point at your plate to estimate calories and macros from a photo.",
  applicationName: "Point & Eat",
  appleWebApp: { capable: true, title: "Point & Eat", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
    other: [{ rel: "mask-icon", url: "/icons/safari-pinned-tab.svg", color: "#0066F5" }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F9FC" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0f1a" },
  ],
};

// Applies the saved theme before first paint to avoid a flash.
const themeScript = `(function(){try{if(/^(www\\.)?pointandeat\\.com$|^site\\./.test(location.hostname))return;var t=localStorage.getItem('fuel-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-native={process.env.NEXT_PUBLIC_NATIVE === "1" ? "" : undefined} className={`${GeistSans.variable} ${GeistMono.variable} ${rubik.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
