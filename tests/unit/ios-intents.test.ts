import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const swift = (folder: string): string =>
  readdirSync(join("ios/App", folder), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".swift"))
    .map((f) => readFileSync(join("ios/App", folder, f), "utf8"))
    .join("\n");

it("keeps Siri's actions out of the widget, where iOS can't find the shortcuts list", () => {
  const spoken = [...swift("Native").matchAll(/AppShortcut\(intent: (\w+)\(/g)].map((m) => m[1]);
  expect(spoken).toHaveLength(5);
  const inWidget = [...(swift("Shared") + swift("Widgets")).matchAll(/struct (\w+): AppIntent/g)].map((m) => m[1]);
  expect(inWidget.length).toBeGreaterThan(0);
  expect(spoken.filter((s) => inWidget.includes(s))).toEqual([]);
});
