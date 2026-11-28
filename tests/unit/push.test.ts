import { afterEach, describe, expect, it } from "vitest";
import { serverEnv } from "@/lib/env";
import { deviceName } from "@/lib/push";

const orig = process.env.VAPID_SUBJECT;
afterEach(() => {
  process.env.VAPID_SUBJECT = orig;
});

describe("push", () => {
  it("normalizes VAPID_SUBJECT to a valid mailto:/https: URL", () => {
    process.env.VAPID_SUBJECT = "me@example.com";
    expect(serverEnv.vapidSubject).toBe("mailto:me@example.com");
    process.env.VAPID_SUBJECT = "mailto:me@example.com";
    expect(serverEnv.vapidSubject).toBe("mailto:me@example.com");
    process.env.VAPID_SUBJECT = "https://fuel.example.com";
    expect(serverEnv.vapidSubject).toBe("https://fuel.example.com");
    process.env.VAPID_SUBJECT = "";
    expect(serverEnv.vapidSubject).toBe("mailto:admin@example.com");
  });
  it("names devices from user agents", () => {
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/27.2 Mobile/15E148 Safari/604.1")).toBe("iPhone");
    expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("Mac · Chrome");
    expect(deviceName(null)).toBe("Device");
  });
});
