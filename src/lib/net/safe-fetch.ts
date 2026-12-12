import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { HttpError } from "../api";
import { serverEnv } from "../env";

/**
 * Fetch a user-supplied URL safely (training calendars, recipe pages): public
 * https hosts only (no private/loopback addresses, re-checked on every
 * redirect), ≤ 3 redirects, a time limit and a size limit.
 */

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** Local test stack only: fixtures are served from 127.0.0.1. Never in production. */
const allowLocal = () => process.env.NODE_ENV !== "production" && process.env.FUEL_ALLOW_LOCAL_CALENDAR === "1";

export interface SafeFetchMessages {
  badUrl: string;
  unreachable: string;
  gone: string;
}

/** Accepts https:// (and webcal://, as https). Returns the URL to fetch. */
export function normalizePublicUrl(input: string, msg: Pick<SafeFetchMessages, "badUrl">): URL {
  const raw = input.trim().replace(/^webcals?:\/\//i, "https://");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "bad_url", msg.badUrl);
  }
  if (url.protocol !== "https:" && !(allowLocal() && url.protocol === "http:")) throw new HttpError(400, "bad_url", "Links must start with https://.");
  if (url.username || url.password) throw new HttpError(400, "bad_url", "That link isn't supported.");
  return url;
}

async function assertPublicHost(url: URL, msg: SafeFetchMessages) {
  if (allowLocal()) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new HttpError(400, "bad_url", msg.unreachable);
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new HttpError(400, "unreachable", msg.unreachable);
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, "bad_url", msg.unreachable);
}

export async function fetchPublicText(input: string, opts: { accept: string; maxBytes: number; timeoutMs?: number; messages: SafeFetchMessages }): Promise<{ text: string; finalUrl: string }> {
  const msg = opts.messages;
  let url = normalizePublicUrl(input, msg);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url, msg);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      headers: { Accept: opts.accept, "User-Agent": `Mozilla/5.0 (compatible; PointAndEat/1.0; +${serverEnv.appUrl}/support)` },
    }).catch(() => {
      throw new HttpError(400, "unreachable", msg.unreachable);
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = normalizePublicUrl(new URL(res.headers.get("location")!, url).toString(), msg);
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new HttpError(400, "gone", msg.gone);
    if (!res.ok) throw new HttpError(400, "unreachable", `${msg.unreachable} (error ${res.status})`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > opts.maxBytes) throw new HttpError(400, "too_large", "That page is too large to read.");
    const reader = res.body?.getReader();
    if (!reader) throw new HttpError(400, "unreachable", msg.unreachable);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > opts.maxBytes) {
        await reader.cancel();
        throw new HttpError(400, "too_large", "That page is too large to read.");
      }
      chunks.push(value);
    }
    return { text: new TextDecoder().decode(Buffer.concat(chunks)), finalUrl: url.toString() };
  }
  throw new HttpError(400, "unreachable", "That link redirects too many times.");
}
