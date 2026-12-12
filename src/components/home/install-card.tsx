"use client";
import { Share, SquarePlus, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/primitives";
import { isStandalone } from "@/lib/client/hooks";

export function InstallSteps() {
  return (
    <ol className="space-y-2 text-sm">
      <li className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold">1</span> Open Point & Eat in <b>Safari</b>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold">2</span> Tap <Share className="h-4 w-4 text-primary" /> <b>Share</b>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold">3</span> Choose <SquarePlus className="h-4 w-4" /> <b>Add to Home Screen</b>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold">4</span> Open Point & Eat from your Home Screen
      </li>
    </ol>
  );
}

/** Dismissible install prompt; hidden when already installed. */
export function InstallCard() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      const dismissed = localStorage.getItem("fuel-install-dismissed") === "1";
      const isMobile = /iphone|ipad|ipod|android/i.test(navigator.userAgent);
      setShow(!dismissed && !isStandalone() && isMobile);
    } catch {
      setShow(false);
    }
  }, []);
  if (!show) return null;
  return (
    <Card className="relative p-4">
      <button
        className="absolute right-2 top-2 rounded-full p-2 text-fg-subtle hover:bg-muted"
        aria-label="Dismiss"
        onClick={() => {
          try {
            localStorage.setItem("fuel-install-dismissed", "1");
          } catch {
            /* ignore */
          }
          setShow(false);
        }}
      >
        <X className="h-4 w-4" />
      </button>
      <div className="mb-3 flex items-center gap-3">
        <Image src="/icons/icon-192.png" alt="" width={44} height={44} className="rounded-xl" />
        <div>
          <div className="font-semibold">Install Point & Eat</div>
          <div className="text-xs text-fg-muted">Get the full-screen app experience</div>
        </div>
      </div>
      <InstallSteps />
    </Card>
  );
}
