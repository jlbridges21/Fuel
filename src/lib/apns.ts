import "server-only";
import http2 from "node:http2";
import { APP_BUNDLE_ID, apnsEnv } from "./env";
import { signEs256 } from "./jwt";

export type ApnsEnvironment = "sandbox" | "production";
export interface ApnsMessage {
  title: string;
  body: string;
  url: string;
  thread?: string;
  scan?: string;
}
export interface ApnsReply {
  status: number | null;
  reason: string;
}
export type ApnsOutcome = { ok: true; environment: ApnsEnvironment } | { ok: false; status: number | null; reason: string; gone: boolean };

let provider: { token: string; at: number; keyId: string } | null = null;
/** Apple wants the same provider token reused for 20–60 minutes. */
function providerToken(fresh = false): string {
  const keyId = apnsEnv.keyId!;
  if (!fresh && provider && provider.keyId === keyId && Date.now() - provider.at < 45 * 60_000) return provider.token;
  provider = { token: signEs256(apnsEnv.privateKey!, { kid: keyId }, { iss: apnsEnv.teamId, iat: Math.floor(Date.now() / 1000) }), at: Date.now(), keyId };
  return provider.token;
}

/** One HTTP/2 connection per Apple host, shared by a batch and closed afterwards. */
export class ApnsConnection {
  private sessions = new Map<string, http2.ClientHttp2Session>();

  private session(origin: string): http2.ClientHttp2Session {
    const open = this.sessions.get(origin);
    if (open && !open.closed && !open.destroyed) return open;
    const s = http2.connect(origin);
    s.on("error", () => undefined); // reported by the request that was using it
    this.sessions.set(origin, s);
    return s;
  }

  request(environment: ApnsEnvironment, token: string, message: ApnsMessage, ttlSeconds: number, freshToken = false): Promise<ApnsReply> {
    const base = new URL(apnsEnv.host(environment));
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: ApnsReply) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };
      const timer = setTimeout(() => {
        req?.close(http2.constants.NGHTTP2_CANCEL);
        finish({ status: null, reason: "timeout" });
      }, 10_000);
      let req: http2.ClientHttp2Stream | null = null;
      try {
        req = this.session(base.origin).request({
          ":method": "POST",
          ":path": `${base.pathname.replace(/\/$/, "")}/3/device/${token}`,
          authorization: `bearer ${providerToken(freshToken)}`,
          "apns-topic": APP_BUNDLE_ID,
          "apns-push-type": "alert",
          "apns-priority": "10",
          "apns-expiration": String(Math.floor(Date.now() / 1000) + ttlSeconds),
          "content-type": "application/json",
          ...(message.scan ? { "apns-collapse-id": message.scan } : {}),
        });
      } catch (e) {
        return finish({ status: null, reason: (e as Error).message.slice(0, 100) });
      }
      let status = 0;
      let text = "";
      req.setEncoding("utf8");
      req.on("response", (h) => (status = Number(h[":status"])));
      req.on("data", (d: string) => (text += d));
      req.on("error", (e) => finish({ status: null, reason: e.message.slice(0, 100) }));
      req.on("end", () => {
        let reason = "";
        try {
          reason = text ? String((JSON.parse(text) as { reason?: string }).reason ?? "") : "";
        } catch {
          /* no body */
        }
        finish({ status: status || null, reason });
      });
      req.end(JSON.stringify({ aps: { alert: { title: message.title, body: message.body }, sound: "default", ...(message.thread ? { "thread-id": message.thread } : {}) }, url: message.url, ...(message.scan ? { scan: message.scan } : {}) }));
    });
  }

  /**
   * Deliver to one device. A token only works in the environment it came from
   * (Xcode builds: sandbox; TestFlight and the App Store: production), so a
   * rejected token is tried once in the other before it counts as gone.
   */
  async deliver(token: string, environment: ApnsEnvironment, message: ApnsMessage, ttlSeconds: number): Promise<ApnsOutcome> {
    let r = await this.request(environment, token, message, ttlSeconds);
    if (r.status === 403 && r.reason === "ExpiredProviderToken") r = await this.request(environment, token, message, ttlSeconds, true);
    if (r.status === 200) return { ok: true, environment };
    if (r.status === 400 && r.reason === "BadDeviceToken") {
      const other = environment === "sandbox" ? "production" : "sandbox";
      const second = await this.request(other, token, message, ttlSeconds);
      if (second.status === 200) return { ok: true, environment: other };
      const gone = second.status === 410 || (second.status === 400 && second.reason === "BadDeviceToken");
      return { ok: false, ...(gone ? second : { status: second.status, reason: second.reason }), gone };
    }
    return { ok: false, ...r, gone: r.status === 410 };
  }

  close() {
    for (const s of this.sessions.values()) s.close();
    this.sessions.clear();
  }
}
