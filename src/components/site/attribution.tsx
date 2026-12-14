"use client";
import { useEffect } from "react";
import { ATTRIBUTION_COOKIE, attributionCookieString, captureAttribution } from "@/lib/attribution";

/**
 * Remembers where a visitor first came from (UTM tags, external referrer,
 * landing page, blog post) in a first-party cookie on .pointandeat.com, so the
 * app can credit the sign-up. First visit only; no third-party scripts.
 */
export function AttributionCapture() {
  useEffect(() => {
    try {
      if (document.cookie.split(/;\s*/).some((c) => c.startsWith(`${ATTRIBUTION_COOKIE}=`))) return;
      const a = captureAttribution(window.location.href, document.referrer);
      document.cookie = attributionCookieString(a, window.location.hostname, window.location.protocol === "https:");
    } catch {
      /* attribution never breaks the site */
    }
  }, []);
  return null;
}
