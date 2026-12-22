"use client";
/**
 * Crash reports (Sentry). Off unless a DSN is set. A report is rebuilt from a
 * short list of allowed fields, so nothing about the person or what they were
 * doing can be added by accident: no meals, photos, health data, emails,
 * tokens, page contents, addresses visited or clicks.
 */
import type { ErrorEvent, StackFrame } from "@sentry/react";
import { NATIVE, nativeConfig } from "@/lib/native/flag";

/** Errors the browser itself writes. Any other message could quote what someone typed. */
const BUILT_IN = new Set(["TypeError", "ReferenceError", "RangeError", "SyntaxError", "ChunkLoadError"]);

function safeMessage(type: string | undefined, value: string | undefined): string {
  if (!type || !BUILT_IN.has(type) || !value) return "[removed]";
  return value
    .replace(/(["'`“‘]).*?(["'`”’]|$)/g, "[…]")
    .replace(/\S*[@/\\]\S*/g, "[…]")
    .replace(/\S{25,}/g, "[…]")
    .replace(/\d+/g, "#")
    .slice(0, 160);
}

const safeFile = (f: string | undefined) => f?.replace(/[?#].*$/, "");

export function cleanReport(event: ErrorEvent): ErrorEvent {
  const frame = (f: StackFrame): StackFrame => ({ filename: safeFile(f.filename), function: f.function, lineno: f.lineno, colno: f.colno, in_app: f.in_app });
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    sdk: event.sdk,
    tags: { app: NATIVE ? "iphone" : "web" },
    exception: event.exception && {
      values: event.exception.values?.map((x) => ({
        type: x.type,
        value: safeMessage(x.type, x.value),
        mechanism: x.mechanism && { type: x.mechanism.type, handled: x.mechanism.handled },
        stacktrace: x.stacktrace && { frames: x.stacktrace.frames?.map(frame) },
      })),
    },
    // Matches minified code to our source files; IDs and file names only.
    debug_meta: event.debug_meta,
  };
}

let started = false;
export async function startCrashReporting(): Promise<void> {
  if (started) return;
  started = true;
  const native = NATIVE ? nativeConfig() : null;
  const dsn = native ? native.sentryDsn : process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  const S = await import("@sentry/react");
  S.init({
    dsn,
    release: native ? `ios@${native.version}+${native.build}` : undefined,
    environment: native ? native.configuration.toLowerCase() : process.env.NODE_ENV,
    defaultIntegrations: false,
    integrations: [S.globalHandlersIntegration(), S.functionToStringIntegration(), S.dedupeIntegration()],
    maxBreadcrumbs: 0,
    sampleRate: 1,
    beforeSend: cleanReport,
  });
}
