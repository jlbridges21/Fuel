"use client";
/**
 * The app's own native plugins (Swift sources in ios/App/App/Plugins). Import
 * this file only through native() so the website never downloads it.
 */
import { registerPlugin } from "@capacitor/core";
import type { HealthPlugin } from "./health";
import type { PurchasesPlugin } from "./purchases";
import type { ScansPlugin } from "./scans";

export interface SecurePlugin {
  /** The saved session, or null when there isn't one. Rejects if the Keychain can't be read right now. */
  get(o: { key: string }): Promise<{ value: string | null }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
}

export interface StorePlugin {
  /** Encrypted-at-rest files in a folder per user, excluded from backups. */
  read(o: { user: string; name: string }): Promise<{ value: string | null }>;
  write(o: { user: string; name: string; value: string }): Promise<void>;
  remove(o: { user: string; name: string }): Promise<void>;
  eraseUser(o: { user: string }): Promise<void>;
}

export interface AppleCredential {
  identityToken: string;
  authorizationCode: string | null;
  user: string;
  givenName: string | null;
  familyName: string | null;
}

export interface ApplePlugin {
  /** Shows Apple's sheet. `nonce` is the SHA-256 of the raw nonce. Rejects with code "canceled" when closed. */
  signIn(o: { nonce: string }): Promise<AppleCredential>;
}

/** Automated tests run the bundle in a browser and supply stand-ins; the app never does. */
const web = (name: string) => () => (globalThis as { __PE_TEST_PLUGINS__?: Record<string, object> }).__PE_TEST_PLUGINS__?.[name] ?? {};

export const Secure = registerPlugin<SecurePlugin>("PointEatSecure", { web: web("PointEatSecure") as never });
export const Store = registerPlugin<StorePlugin>("PointEatStore", { web: web("PointEatStore") as never });
export const Scans = registerPlugin<ScansPlugin>("PointEatScans", { web: web("PointEatScans") as never });
export const Health = registerPlugin<HealthPlugin>("PointEatHealth", { web: web("PointEatHealth") as never });
export const Purchases = registerPlugin<PurchasesPlugin>("PointEatPurchases", { web: web("PointEatPurchases") as never });
export const Apple = registerPlugin<ApplePlugin>("PointEatApple", { web: web("PointEatApple") as never });

export { App } from "@capacitor/app";
export { Browser } from "@capacitor/browser";
export { Directory, Filesystem } from "@capacitor/filesystem";
export { Keyboard } from "@capacitor/keyboard";
export { PushNotifications } from "@capacitor/push-notifications";
export { Share } from "@capacitor/share";
export { SplashScreen } from "@capacitor/splash-screen";
export { StatusBar, Style } from "@capacitor/status-bar";
