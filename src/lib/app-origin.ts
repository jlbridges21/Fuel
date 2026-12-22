/**
 * Cross-origin access to /api for the iPhone app only. The app's bundled pages
 * run at capacitor://localhost, a scheme no website can use. Requests carry an
 * Authorization header, never cookies, so credentials are not allowed here.
 */
export const APP_ORIGIN = "capacitor://localhost";

export function isAppOrigin(origin: string | null, env: { NODE_ENV?: string; APP_TEST_ORIGIN?: string } = process.env): boolean {
  if (!origin) return false;
  if (origin === APP_ORIGIN) return true;
  // Lets automated tests open the app bundle in a normal browser. Ignored in production.
  return env.NODE_ENV !== "production" && Boolean(env.APP_TEST_ORIGIN) && origin === env.APP_TEST_ORIGIN;
}

export function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-App-Version",
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** The Supabase access token from an Authorization header, or null when the header isn't one. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(header?.trim() ?? "");
  return m ? m[1] : null;
}
