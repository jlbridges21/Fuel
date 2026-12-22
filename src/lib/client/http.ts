"use client";
import { NATIVE, nativeConfig } from "../native/flag";
import { accessToken, renewToken } from "../native/session";

/** Couldn't reach the server (or the sign-in server) right now. */
export class ConnectionError extends Error {}

/**
 * fetch() for our own API. On the web it is a plain same-origin request with
 * cookies. In the iPhone app it goes to the server with the access token, and
 * renews the token once if the server says it has expired.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!NATIVE) return fetch(path, { credentials: "same-origin", ...init });

  const { apiUrl, version } = nativeConfig();
  const send = (token: string | null) => {
    const headers = new Headers(init.headers);
    headers.set("X-App-Version", version);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(apiUrl + path, { ...init, headers, credentials: "omit" });
  };
  const current = await accessToken();
  if (current.unavailable) throw new ConnectionError("Couldn't check your sign-in.");
  const res = await send(current.token);
  if (res.status !== 401 || !current.token) return res;
  const renewed = await renewToken(current.token);
  if (renewed.unavailable) throw new ConnectionError("Couldn't check your sign-in.");
  return renewed.token ? send(renewed.token) : res;
}
