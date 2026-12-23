import { describe, expect, it } from "vitest";
import { clocksDiffer, zoneName } from "@/lib/travel";

describe("time zones after a flight", () => {
  const winter = new Date("2026-12-23T12:00:00Z");
  it("notices a different clock", () => expect(clocksDiffer("America/Chicago", "Asia/Tokyo", winter)).toBe(true));
  it("ignores another name for the same clock", () => expect(clocksDiffer("America/Chicago", "America/Winnipeg", winter)).toBe(false));
  it("follows daylight saving", () => {
    expect(clocksDiffer("America/Phoenix", "America/Denver", winter)).toBe(false);
    expect(clocksDiffer("America/Phoenix", "America/Denver", new Date("2026-07-01T12:00:00Z"))).toBe(true);
  });
  it("never throws on an unknown zone", () => expect(clocksDiffer("Nowhere/Land", "Asia/Tokyo", winter)).toBe(false));
  it("names places plainly", () => expect(zoneName("America/New_York")).toBe("New York"));
});
