import { describe, it, expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- source-scanning guard test reads repo files, not app storage
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CONTRAST_THRESHOLD,
  ContrastRole,
  Theme,
  compositeOver,
  contrastRatio,
  describeResult,
  evaluatePair,
  parseColor,
  readTokens,
  relativeLuminance,
  resolveToken,
  toHex8,
  type ContrastPair,
} from "./contrast";
import { CONTRAST_PAIRS } from "./contrast-pairs";

const BLACK = { r: 0, g: 0, b: 0, a: 1 };
const WHITE = { r: 255, g: 255, b: 255, a: 1 };

describe("contrastRatio", () => {
  it("is 21:1 for black on white and 1:1 for a colour on itself", () => {
    expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, BLACK)).toBeCloseTo(21, 5);
    expect(contrastRatio(WHITE, WHITE)).toBeCloseTo(1, 5);
  });

  it("matches the published ratio for #767676 on white (4.54:1)", () => {
    expect(contrastRatio(parseColor("#767676"), WHITE)).toBeCloseTo(4.54, 2);
  });

  it("composites a translucent foreground over the background first", () => {
    const halfBlack = { r: 0, g: 0, b: 0, a: 0.5 };
    const flat = compositeOver(halfBlack, WHITE);
    expect(contrastRatio(halfBlack, WHITE)).toBeCloseTo(contrastRatio(flat, WHITE), 8);
  });

  it("computes relative luminance of black and white", () => {
    expect(relativeLuminance(BLACK)).toBe(0);
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 8);
  });
});

describe("parseColor", () => {
  it("parses 3, 4, 6 and 8 digit hex", () => {
    expect(parseColor("#fff")).toEqual(WHITE);
    expect(parseColor("#0000")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColor("#0e8b80")).toEqual({ r: 14, g: 139, b: 128, a: 1 });
    expect(parseColor("#00000080").a).toBeCloseTo(0.502, 3);
  });

  it("parses rgb() and rgba() in comma and space syntax, with percent channels and alpha", () => {
    expect(parseColor("rgba(20, 20, 18, 0.08)")).toEqual({ r: 20, g: 20, b: 18, a: 0.08 });
    expect(parseColor("rgb(255 0 0 / 50%)")).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(parseColor("rgb(100%, 0%, 0%)")).toEqual({ r: 255, g: 0, b: 0, a: 1 });
    expect(parseColor("rgb(300, -5, 0)")).toEqual({ r: 255, g: 0, b: 0, a: 1 });
  });

  it("parses oklch() to sRGB", () => {
    const white = parseColor("oklch(1 0 0)");
    expect([white.r, white.g, white.b].every((channel) => Math.abs(channel - 255) < 0.01)).toBe(true);
    expect(parseColor("oklch(0 0 0)")).toMatchObject({ r: 0, g: 0, b: 0 });
    const red = parseColor("oklch(0.577 0.245 27.325)");
    expect(red.r).toBeGreaterThan(220);
    expect(red.g).toBeLessThan(10);
    expect(parseColor("oklch(50% 0.1 200 / 0.4)").a).toBe(0.4);
  });

  it("throws on unsupported or malformed colours", () => {
    expect(() => parseColor("red")).toThrow("Unsupported colour");
    expect(() => parseColor("#12")).toThrow("Unparseable hex");
    expect(() => parseColor("#gggggg")).toThrow("Unparseable hex");
    expect(() => parseColor("rgb(1, 2)")).toThrow("Unparseable rgb");
    expect(() => parseColor("rgb(a, b, c)")).toThrow("Unparseable rgb");
    expect(() => parseColor("rgba(1, 2, 3, x)")).toThrow("Unparseable alpha");
    expect(() => parseColor("oklch(1 0)")).toThrow("Unparseable oklch");
    expect(() => parseColor("oklch(a b c)")).toThrow("Unparseable oklch");
  });
});

describe("compositeOver", () => {
  it("blends by alpha and returns the union alpha", () => {
    const result = compositeOver({ r: 0, g: 0, b: 0, a: 0.5 }, WHITE);
    expect(result.r).toBeCloseTo(127.5, 5);
    expect(result.a).toBe(1);
    expect(compositeOver({ r: 255, g: 0, b: 0, a: 0.5 }, { r: 0, g: 0, b: 255, a: 0.5 }).a).toBeCloseTo(0.75, 8);
  });

  it("returns fully transparent when both layers are transparent", () => {
    expect(compositeOver({ r: 9, g: 9, b: 9, a: 0 }, { r: 1, g: 1, b: 1, a: 0 }).a).toBe(0);
  });
});

describe("readTokens and resolveToken", () => {
  const css = `
    @theme inline { --color-x: var(--x); }
    :root {
      /* comment; with: --fake: #000; */
      --bg: #ffffff;
      --accent: #0e8b80;
      --alias: var(--accent);
      --danger: var(--destructive);
      --destructive: oklch(0.577 0.245 27.325);
      --loop-a: var(--loop-b);
      --loop-b: var(--loop-a);
      --font: 12px;
    }
    html[data-font-size="small"] { --bg: #000000; }
    .dark {
      --bg: #000000;
      --accent: #2bb5a6;
    }
  `;

  it("reads :root for light and layers .dark over it for dark", () => {
    expect(readTokens(css, Theme.Light).bg).toBe("#ffffff");
    expect(readTokens(css, Theme.Dark).bg).toBe("#000000");
    expect(readTokens(css, Theme.Dark).destructive).toBe("oklch(0.577 0.245 27.325)");
    expect(readTokens(css, Theme.Light)).not.toHaveProperty("fake");
  });

  it("returns only :root tokens when a theme block is missing", () => {
    expect(readTokens(":root { --bg: #fff; }", Theme.Dark)).toEqual({ bg: "#fff" });
    expect(readTokens("", Theme.Light)).toEqual({});
  });

  it("follows var() aliases to a colour in each theme", () => {
    expect(resolveToken(readTokens(css, Theme.Light), "alias")).toMatchObject({ r: 14, g: 139, b: 128 });
    expect(resolveToken(readTokens(css, Theme.Dark), "alias")).toMatchObject({ r: 43, g: 181, b: 166 });
    expect(resolveToken(readTokens(css, Theme.Light), "danger").r).toBeGreaterThan(200);
  });

  it("throws naming a missing token", () => {
    expect(() => resolveToken(readTokens(css, Theme.Light), "nope")).toThrow("Token --nope is not defined");
  });

  it("throws on alias cycles and on values that are not colours", () => {
    expect(() => resolveToken(readTokens(css, Theme.Light), "loop-a")).toThrow("aliases too deeply");
    expect(() => resolveToken(readTokens(css, Theme.Light), "font")).toThrow("Token --font: Unsupported colour");
  });
});

describe("evaluatePair", () => {
  const tokens = {
    bg: "#ffffff",
    surface: "#f0f0f0",
    ink: "#000000",
    pale: "#eeeeee",
    tint: "rgba(0, 0, 0, 0.5)",
    scrim: "rgba(0, 0, 0, 0.6)",
  };

  it("measures an opaque pair once", () => {
    const pair: ContrastPair = { fg: "ink", bg: "bg", role: ContrastRole.Text, where: "test" };
    const [result, ...rest] = evaluatePair(tokens, pair, Theme.Light);
    expect(rest).toEqual([]);
    expect(result).toMatchObject({ pass: true, required: 4.5, backdrop: undefined });
    expect(result.ratio).toBeCloseTo(21, 5);
  });

  it("fails and reports a pair under its threshold", () => {
    const pair: ContrastPair = { fg: "pale", bg: "bg", role: ContrastRole.Ui, where: "test" };
    const [result] = evaluatePair(tokens, pair, Theme.Dark);
    expect(result.pass).toBe(false);
    expect(describeResult(result)).toMatch(/^--pale on --bg \(ui, dark\): 1\.\d\d:1, needs 3:1$/);
  });

  it("composites a translucent background over both backdrop surfaces", () => {
    const pair: ContrastPair = { fg: "ink", bg: "tint", role: ContrastRole.Text, where: "test" };
    const results = evaluatePair(tokens, pair, Theme.Light);
    expect(results.map((result) => result.backdrop)).toEqual(["bg", "surface"]);
    expect(results[0].ratio).toBeGreaterThan(results[1].ratio);
    expect(describeResult(results[1])).toContain("over --surface");
  });

  it("composites layers over the background before measuring", () => {
    const pair: ContrastPair = { fg: "bg", bg: "bg", layers: ["scrim"], role: ContrastRole.Text, where: "test" };
    const [result] = evaluatePair(tokens, pair, Theme.Light);
    expect(result.ratio).toBeGreaterThan(5);
    expect(describeResult(result)).toContain("--bg on --bg + --scrim");
  });

  it("tints the background by bgAlpha and names the tint in the message", () => {
    const pair: ContrastPair = { fg: "ink", bg: "ink", bgAlpha: 0.1, role: ContrastRole.Text, where: "test" };
    const results = evaluatePair(tokens, pair, Theme.Light);
    expect(results.map((result) => result.backdrop)).toEqual(["bg", "surface"]);
    expect(describeResult(results[0])).toContain("--ink on --ink/10% over --bg");
  });

  it("skips a pair outside its themes", () => {
    const pair: ContrastPair = { fg: "ink", bg: "bg", themes: [Theme.Dark], role: ContrastRole.Text, where: "test" };
    expect(evaluatePair(tokens, pair, Theme.Light)).toEqual([]);
    expect(evaluatePair(tokens, pair, Theme.Dark)).toHaveLength(1);
  });

  it("throws naming a token the pair needs but the CSS lacks", () => {
    const pair: ContrastPair = { fg: "missing", bg: "bg", role: ContrastRole.Text, where: "test" };
    expect(() => evaluatePair(tokens, pair, Theme.Light)).toThrow("Token --missing is not defined");
  });
});

describe("CONTRAST_PAIRS against globals.css", () => {
  it("uses WCAG thresholds: 4.5 for text, 3 for large text and UI", () => {
    expect(CONTRAST_THRESHOLD).toEqual({ text: 4.5, large: 3, ui: 3 });
  });

  it.each(Object.values(Theme))("passes every pair in the %s theme", async (theme) => {
    const css = await readFile(join(process.cwd(), "src", "app", "globals.css"), "utf8");
    const tokens = readTokens(css, theme);
    const failures = CONTRAST_PAIRS.flatMap((pair) => evaluatePair(tokens, pair, theme))
      .filter((result) => !result.pass)
      .map(describeResult);
    expect(failures).toEqual([]);
  });

  it.each(Object.values(Theme))("defines --fg-on-accent and --danger-fg in the %s theme", async (theme) => {
    const css = await readFile(join(process.cwd(), "src", "app", "globals.css"), "utf8");
    const tokens = readTokens(css, theme);
    expect(() => resolveToken(tokens, "fg-on-accent")).not.toThrow();
    expect(() => resolveToken(tokens, "danger-fg")).not.toThrow();
  });

  it("defines --fg-on-accent and --danger-fg in both :root and .dark, not only by inheritance", async () => {
    const css = await readFile(join(process.cwd(), "src", "app", "globals.css"), "utf8");
    const darkOnly = readTokens(css.replace(/:root\s*\{/, ".unused {"), Theme.Dark);
    expect(darkOnly).toHaveProperty("fg-on-accent");
    expect(darkOnly).toHaveProperty("danger-fg");
  });

  it("lists each pair once", () => {
    const keys = CONTRAST_PAIRS.map(
      (pair) =>
        `${pair.fg}|${pair.bg}|${pair.layers?.join("+") ?? ""}|${pair.bgAlpha ?? ""}|${pair.themes?.join("+") ?? ""}|${pair.role}`
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("hsl() parsing", () => {
  it("parses space and comma syntax with an optional alpha", () => {
    expect(toHex8(parseColor("hsl(0 100% 50%)"))).toBe("#FF0000FF");
    expect(toHex8(parseColor("hsl(-1e-17 100% 50%)"))).toBe("#FF0000FF");
    expect(toHex8(parseColor("hsl(120, 100%, 25%)"))).toBe("#008000FF");
    expect(toHex8(parseColor("hsla(240 100% 50% / 0.5)"))).toBe("#0000FF80");
    expect(toHex8(parseColor("hsl(199deg 70% 38%)"))).toBe("#1D7AA5FF");
  });

  it("wraps hues and handles grey", () => {
    expect(toHex8(parseColor("hsl(360 100% 50%)"))).toBe("#FF0000FF");
    expect(toHex8(parseColor("hsl(-120 100% 50%)"))).toBe("#0000FFFF");
    expect(toHex8(parseColor("hsl(90 0% 50%)"))).toBe("#808080FF");
  });

  it("covers every hue sector", () => {
    expect(toHex8(parseColor("hsl(30 100% 50%)"))).toBe("#FF8000FF");
    expect(toHex8(parseColor("hsl(90 100% 50%)"))).toBe("#80FF00FF");
    expect(toHex8(parseColor("hsl(150 100% 50%)"))).toBe("#00FF80FF");
    expect(toHex8(parseColor("hsl(210 100% 50%)"))).toBe("#0080FFFF");
    expect(toHex8(parseColor("hsl(270 100% 50%)"))).toBe("#8000FFFF");
    expect(toHex8(parseColor("hsl(330 100% 50%)"))).toBe("#FF0080FF");
  });

  it("throws on malformed hsl", () => {
    expect(() => parseColor("hsl(1 2)")).toThrow(/Unparseable hsl/);
    expect(() => parseColor("hsl(a b c)")).toThrow(/Unparseable hsl/);
  });
});

describe("toHex8", () => {
  it("formats uppercase #RRGGBBAA", () => {
    expect(toHex8({ r: 255, g: 0, b: 10, a: 1 })).toBe("#FF000AFF");
    expect(toHex8({ r: 0, g: 0, b: 0, a: 0 })).toBe("#00000000");
  });

  it("rounds channels and alpha", () => {
    expect(toHex8({ r: 12.4, g: 12.6, b: 0.5, a: 0.07 })).toBe("#0C0D0112");
    expect(toHex8({ r: 0, g: 0, b: 0, a: 0.1 })).toBe("#0000001A");
  });

  it("clamps out-of-range values", () => {
    expect(toHex8({ r: -5, g: 300, b: 128, a: 2 })).toBe("#00FF80FF");
    expect(toHex8({ r: 0, g: 0, b: 0, a: -1 })).toBe("#00000000");
  });
});
