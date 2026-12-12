import { describe, expect, it } from "vitest";
import { parseDuration } from "@/lib/activity/units";

describe("workout screenshot durations", () => {
  it("parses clock and spelled-out times", () => {
    expect(parseDuration("1:23:45")).toBe(5025);
    expect(parseDuration("23:45")).toBe(1425);
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration("1h 20m")).toBe(4800);
  });
  it("rejects nonsense", () => {
    expect(parseDuration("12:75")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
    expect(parseDuration("")).toBeNull();
  });
});
