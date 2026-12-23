const BIG = /^var\(--text-(xl|\dxl)\)$/;

/**
 * Multiplies every font size in a stylesheet by --ts, or by --tt for titles (20px and up).
 * Sizes relative to their parent (em, %, inherit) already follow it. -webkit-text-size-adjust
 * can't be used instead: WebKit applies it again at every nested element.
 */
export function scaleText(css) {
  return css.replace(/font-size:([^;}!]+)/g, (all, value) => {
    const size = /^([\d.]+)(px|rem)$/.exec(value);
    if (!size && !value.startsWith("var(--text-")) return all;
    const title = size ? Number(size[1]) * (size[2] === "rem" ? 16 : 1) >= 20 : BIG.test(value);
    return `font-size:calc(${value}*var(--${title ? "tt" : "ts"},1))`;
  });
}
