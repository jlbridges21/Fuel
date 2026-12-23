import { describe, expect, it } from "vitest";
import { scaleText } from "../../scripts/scale-text.mjs";

describe("text size in the iPhone app", () => {
  it("scales text and, less, titles", () => {
    expect(scaleText(".a{font-size:15px}")).toBe(".a{font-size:calc(15px*var(--ts,1))}");
    expect(scaleText(".a{font-size:var(--text-sm);line-height:1}")).toBe(".a{font-size:calc(var(--text-sm)*var(--ts,1));line-height:1}");
    expect(scaleText(".a{font-size:var(--text-3xl)}")).toBe(".a{font-size:calc(var(--text-3xl)*var(--tt,1))}");
    expect(scaleText(".a{font-size:1.75rem}")).toBe(".a{font-size:calc(1.75rem*var(--tt,1))}");
  });
  it("leaves sizes that follow their parent alone", () => {
    for (const v of ["inherit", "1em", "80%", "max(16px,1em)"]) expect(scaleText(`.a{font-size:${v}}`)).toBe(`.a{font-size:${v}}`);
  });
});
