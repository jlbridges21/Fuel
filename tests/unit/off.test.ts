import { describe, expect, it } from "vitest";
import { offBarcode, offBarcodes } from "@/lib/nutrition/off";

describe("Open Food Facts credit", () => {
  it("credits barcode products, including edited ones", () => {
    expect(offBarcode({ source: "product_db", external_id: "3017620422003" })).toBe("3017620422003");
    expect(offBarcode({ source: "user", external_id: "3017620422003" })).toBe("3017620422003");
    expect(offBarcode({ source: "ai", external_id: "3017620422003" })).toBe("3017620422003");
  });
  it("ignores USDA, restaurant and plain items", () => {
    expect(offBarcode({ source: "usda", external_id: "2345678" })).toBeNull();
    expect(offBarcode({ source: "user", external_id: "2345678" })).toBeNull();
    expect(offBarcode({ source: "product_db", external_id: "restaurant:chipotle:bowl" })).toBeNull();
    expect(offBarcode({ source: "ai", external_id: null })).toBeNull();
  });
  it("lists each product once", () => {
    const a = { source: "product_db" as const, external_id: "3017620422003" };
    expect(offBarcodes([a, a, { source: "ai", external_id: null }])).toEqual(["3017620422003"]);
  });
});
