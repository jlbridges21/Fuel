/** Versions and wording shared by the server (which enforces) and the app (which asks). */

/** Raise this when what is sent, to whom, or why changes: everyone is asked again. */
export const AI_CONSENT_VERSION = "2026-12-14";
export const TERMS_VERSION = "2026-12-14";

export type AiConsentState = "granted" | "declined" | "unasked";

export const AI_CONSENT_REQUIRED_MESSAGE = "Point & Eat needs your permission before it uses AI. Turn it on in Profile → Privacy & data. Search, barcode, favorites and manual logging work without it.";

/** Fired when the server refused an AI request for lack of permission, so the app can ask. */
export const AI_CONSENT_NEEDED_EVENT = "pe-ai-consent-needed";
