/** True only in the bundle built for the iPhone app (scripts/build-ios-web.mjs). A compile-time constant. */
export const NATIVE = process.env.NEXT_PUBLIC_NATIVE === "1";

export interface NativeConfig {
  apiUrl: string;
  supabaseUrl: string;
  supabaseKey: string;
  sentryDsn: string;
  /** "Debug" or "Release" (the Xcode configuration). */
  configuration: string;
  version: string;
  build: string;
  /** Which Apple push service this build's device tokens belong to. */
  pushEnvironment: "sandbox" | "production";
}

/** Set by the app before any page script runs (ios/App/App/AppConfig.swift). */
export function nativeConfig(): NativeConfig {
  const c = (globalThis as { __PE_CONFIG__?: NativeConfig }).__PE_CONFIG__;
  if (!c) throw new Error("App configuration is missing.");
  return c;
}

/** Meal pages: the app bundle has no server to resolve /meal/<id>, so the id travels as a parameter. */
export function mealHref(id: string, opts: { isNew?: boolean } = {}): string {
  if (NATIVE) return `/meal?id=${encodeURIComponent(id)}${opts.isNew ? "&new=1" : ""}`;
  return `/meal/${id}${opts.isNew ? "?new=1" : ""}`;
}
