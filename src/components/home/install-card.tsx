"use client";
import { NATIVE } from "@/lib/native/flag";
import { Copy, EllipsisVertical, MoreHorizontal, Plus, Share, SquarePlus, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button, Card } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { isStandalone } from "@/lib/client/hooks";

/**
 * "Add to Home Screen" instructions, tailored to the phone and browser.
 * Mobile only: nothing renders on desktop or inside the installed app.
 */
export type InstallPlatform = "ios-safari" | "ios-chrome" | "ios-other" | "android-chrome" | "android-other" | "in-app" | "desktop";

export function detectPlatform(ua: string): InstallPlatform {
  const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
  const android = /android/i.test(ua);
  if (!ios && !android) return "desktop";
  if (/FBAN|FBAV|Instagram|Line\/|TikTok|Snapchat|LinkedInApp|Twitter/i.test(ua)) return "in-app";
  if (ios) return /CriOS/i.test(ua) ? "ios-chrome" : /FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua) ? "ios-other" : "ios-safari";
  return /Chrome\//i.test(ua) && !/SamsungBrowser|EdgA|OPR|Firefox/i.test(ua) ? "android-chrome" : "android-other";
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}
let deferredPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
  });
}

/** Returns the platform once mounted, or null on desktop / when already installed. */
export function useInstallPlatform(): InstallPlatform | null {
  const [p, setP] = useState<InstallPlatform | null>(null);
  useEffect(() => {
    const platform = detectPlatform(navigator.userAgent);
    setP(platform === "desktop" || isStandalone() ? null : platform);
  }, []);
  return p;
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="brand-gradient font-display flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white">{n}</span>
      <span className="pt-0.5 text-[15px] leading-snug">{children}</span>
    </li>
  );
}

const Key = ({ children }: { children: ReactNode }) => <b className="inline-flex items-center gap-1 rounded-lg bg-muted px-1.5 py-0.5 align-middle text-[14px] font-semibold">{children}</b>;

export function InstallSteps({ platform: forced }: { platform?: InstallPlatform } = {}) {
  const [platform, setPlatform] = useState<InstallPlatform>(forced ?? "ios-safari");
  const [canPrompt, setCanPrompt] = useState(false);
  useEffect(() => {
    if (!forced) {
      const p = detectPlatform(navigator.userAgent);
      setPlatform(p === "desktop" ? "ios-safari" : p);
    }
    setCanPrompt(Boolean(deferredPrompt));
  }, [forced]);

  if (platform === "in-app")
    return (
      <div className="space-y-3 text-[15px]">
        <p>You&apos;re viewing this inside another app. Open Point &amp; Eat in your phone&apos;s browser to add it to your Home Screen:</p>
        <ol className="space-y-3">
          <Step n={1}>
            Tap <Key>•••</Key> or <Key>Share</Key> in this app and choose <Key>Open in browser</Key>, or copy the link below.
          </Step>
          <Step n={2}>Then follow the steps shown there.</Step>
        </ol>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            navigator.clipboard?.writeText(window.location.origin).then(
              () => toast.success("Link copied. Paste it into Safari or Chrome."),
              () => toast.error("Couldn't copy. The address is " + window.location.host),
            );
          }}
        >
          <Copy className="h-4 w-4" /> Copy link
        </Button>
      </div>
    );

  if (platform === "android-chrome" || platform === "android-other")
    return (
      <div className="space-y-4">
        {canPrompt && (
          <Button
            className="w-full"
            onClick={async () => {
              const p = deferredPrompt;
              if (!p) return;
              await p.prompt();
              const { outcome } = await p.userChoice;
              deferredPrompt = null;
              setCanPrompt(false);
              if (outcome === "accepted") toast.success("Installed! Open Point & Eat from your Home Screen.");
            }}
          >
            <Plus className="h-4 w-4" /> Install Point &amp; Eat
          </Button>
        )}
        <ol className="space-y-3" data-testid="install-steps">
          {platform === "android-other" && (
            <Step n={1}>
              For the best experience, open this page in <Key>Chrome</Key>.
            </Step>
          )}
          <Step n={platform === "android-other" ? 2 : 1}>
            Tap the <Key>
              <EllipsisVertical className="h-4 w-4" /> menu
            </Key>{" "}
            in the top-right corner.
          </Step>
          <Step n={platform === "android-other" ? 3 : 2}>
            Tap <Key>Add to Home screen</Key> (it may say <Key>Install app</Key>).
          </Step>
          <Step n={platform === "android-other" ? 4 : 3}>
            Tap <Key>Install</Key>, then open Point &amp; Eat from your Home Screen.
          </Step>
        </ol>
      </div>
    );

  if (platform === "ios-chrome")
    return (
      <ol className="space-y-3" data-testid="install-steps">
        <Step n={1}>
          Tap the <Key>
            <Share className="h-4 w-4 text-primary" /> Share
          </Key>{" "}
          button in the address bar at the top.
        </Step>
        <Step n={2}>
          Scroll down and tap <Key>
            <SquarePlus className="h-4 w-4" /> Add to Home Screen
          </Key>
          .
        </Step>
        <Step n={3}>
          Tap <Key>Add</Key>.
        </Step>
        <Step n={4}>Open Point &amp; Eat from your Home Screen and sign in.</Step>
      </ol>
    );

  if (platform === "ios-other")
    return (
      <ol className="space-y-3" data-testid="install-steps">
        <Step n={1}>
          Open this page in <Key>Safari</Key> (or Chrome).
        </Step>
        <Step n={2}>
          Tap <Key>
            <Share className="h-4 w-4 text-primary" /> Share
          </Key>
          , then <Key>Add to Home Screen</Key>.
        </Step>
        <Step n={3}>Open Point &amp; Eat from your Home Screen and sign in.</Step>
      </ol>
    );

  return (
    <ol className="space-y-3" data-testid="install-steps">
      <Step n={1}>
        Tap the <Key>
          <Share className="h-4 w-4 text-primary" /> Share
        </Key>{" "}
        button at the bottom of Safari. Don&apos;t see it? Tap <Key>
          <MoreHorizontal className="h-4 w-4" />
        </Key>{" "}
        first.
      </Step>
      <Step n={2}>
        Scroll down and tap <Key>
          <SquarePlus className="h-4 w-4" /> Add to Home Screen
        </Key>
        .
      </Step>
      <Step n={3}>
        Make sure <Key>Open as Web App</Key> is switched on, then tap <Key>Add</Key>.
      </Step>
      <Step n={4}>Open Point &amp; Eat from your Home Screen and sign in.</Step>
    </ol>
  );
}

const HIDE_KEY = "fuel-install-hidden-until";
const hiddenNow = () => {
  try {
    return Number(localStorage.getItem(HIDE_KEY) ?? 0) > Date.now();
  } catch {
    return false;
  }
};
const hideFor = (days: number) => {
  try {
    localStorage.setItem(HIDE_KEY, String(Date.now() + days * 86_400_000));
  } catch {
    /* ignore */
  }
};

/** Home: the full guide, shown on phones until the app is installed. "Later" hides it for 3 days. */
export function InstallCard() {
  return NATIVE ? null : <WebInstallCard />;
}

function WebInstallCard() {
  const platform = useInstallPlatform();
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(hiddenNow()), []);
  if (!platform || hidden) return null;
  return (
    <Card className="relative overflow-hidden p-5" data-testid="install-card">
      <button
        className="absolute right-2 top-2 rounded-full p-2 text-fg-subtle hover:bg-muted"
        aria-label="Hide for now"
        onClick={() => {
          hideFor(3);
          setHidden(true);
        }}
      >
        <X className="h-4 w-4" />
      </button>
      <div className="mb-4 flex items-center gap-3 pr-8">
        <Image src="/icons/icon-192.png" alt="" width={48} height={48} className="rounded-xl shadow-md" />
        <div>
          <div className="font-display text-lg font-bold leading-tight">Add Point &amp; Eat to your Home Screen</div>
          <div className="text-[13px] text-fg-muted">Opens full-screen like an app{platform.startsWith("ios") ? ", and turns on reminders" : ""}. Takes 10 seconds.</div>
        </div>
      </div>
      <InstallSteps platform={platform} />
    </Card>
  );
}

/** Sign-in and sign-up pages: a short banner that opens the guide. On iPhone the Home Screen app has its own sign-in, so installing first saves signing in twice. */
export function InstallBanner() {
  return NATIVE ? null : <WebInstallBanner />;
}

function WebInstallBanner() {
  const platform = useInstallPlatform();
  const [open, setOpen] = useState(false);
  if (!platform) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="mb-5 flex w-full items-center gap-3 rounded-2xl border border-primary/25 bg-primary-soft/60 p-3 text-left" data-testid="install-banner" aria-label="How to add Point & Eat to your Home Screen">
        <Image src="/icons/icon-192.png" alt="" width={40} height={40} className="rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Get the app on your Home Screen</span>
          <span className="block text-[13px] text-fg-muted">Do this first, then sign in there. Show me how →</span>
        </span>
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="Add to your Home Screen" description="Point & Eat opens full-screen like a regular app.">
        <InstallSteps platform={platform} />
        <p className="mt-5 text-[13px] text-fg-muted">{platform.startsWith("ios") ? "On iPhone, the Home Screen app keeps its own sign-in, so you'll sign in once more there." : "Once it's installed, open it from your Home Screen."}</p>
        <Button className="mt-4 w-full" variant="secondary" onClick={() => setOpen(false)}>
          Got it
        </Button>
      </Sheet>
    </>
  );
}
