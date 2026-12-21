import { describe, it, expect, beforeAll } from "vitest";
// eslint-disable-next-line no-restricted-imports -- reads repo source files and committed design assets, not app storage
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import Ajv from "ajv";
import {
  DESIGN_EXPORT_FORMAT_VERSION,
  DESIGN_FONT_FAMILIES,
  buildDesignExport,
  describeDrift,
  findColorKeyGaps,
  findFirstDifference,
  findUnparseableValues,
  parseLinearGradient,
  resolveColor,
  resolveLength,
  serializeDesignExport,
  type DesignExport,
} from "./design-export";
import { CONTRAST_PAIRS } from "./contrast-pairs";
import { FontWeightScale, TextSizeScale } from "./size-tokens";

const ROOT = join(__dirname, "..", "..");
const css = readFileSync(join(ROOT, "src", "app", "globals.css"), "utf8");
const tailwindTheme = readFileSync(createRequire(import.meta.url).resolve("tailwindcss/theme.css"), "utf8");
const committedText = readFileSync(join(ROOT, "design", "tokens.json"), "utf8");
const schema = JSON.parse(readFileSync(join(ROOT, "design", "tokens.schema.json"), "utf8"));

let built: DesignExport;
beforeAll(() => {
  built = buildDesignExport({ css, tailwindTheme });
});

function buildWith(replace: [string | RegExp, string]): DesignExport {
  const mutated = css.replace(replace[0], replace[1]);
  expect(mutated).not.toBe(css);
  return buildDesignExport({ css: mutated, tailwindTheme });
}

describe("resolveColor", () => {
  const tokens = { base: "#102030", alias: "var(--base)", loop: "var(--loop)", faded: "rgba(255, 0, 0, 0.5)" };

  it("resolves hex, rgba, hsl, oklch and transparent", () => {
    expect(resolveColor("#fff", tokens)).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(resolveColor("transparent", tokens)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(resolveColor("hsl(0 100% 50%)", tokens).r).toBe(255);
    expect(resolveColor("oklch(1 0 0)", tokens).g).toBeCloseTo(255, 0);
  });

  it("follows var() aliases and throws on missing or looping ones", () => {
    expect(resolveColor("var(--alias)", tokens)).toEqual({ r: 16, g: 32, b: 48, a: 1 });
    expect(() => resolveColor("var(--missing)", tokens)).toThrow("Token --missing is not defined");
    expect(() => resolveColor("var(--loop)", tokens)).toThrow("aliases too deeply");
  });

  it("resolves color-mix against transparent by scaling alpha", () => {
    expect(resolveColor("color-mix(in srgb, var(--faded) 50%, transparent)", tokens)).toEqual({
      r: 255,
      g: 0,
      b: 0,
      a: 0.25,
    });
  });

  it("rejects color-mix shapes it does not read", () => {
    expect(() => resolveColor("color-mix(in oklch, red 50%, blue)", tokens)).toThrow(/Unsupported color-mix/);
  });
});

describe("resolveLength", () => {
  const tokens = { radius: "0.625rem", alias: "var(--radius)" };

  it("converts rem at 16px and reads px and zero", () => {
    expect(resolveLength("0.625rem", tokens)).toBe(10);
    expect(resolveLength("12px", tokens)).toBe(12);
    expect(resolveLength("0", tokens)).toBe(0);
  });

  it("resolves var() and calc() sums and differences", () => {
    expect(resolveLength("var(--alias)", tokens)).toBe(10);
    expect(resolveLength("calc(var(--radius) - 4px)", tokens)).toBe(6);
    expect(resolveLength("calc(var(--radius) + 4px)", tokens)).toBe(14);
  });

  it("throws on missing tokens, loops and unsupported units", () => {
    expect(() => resolveLength("var(--missing)", tokens)).toThrow("Token --missing is not defined");
    expect(() => resolveLength("var(--loop)", { loop: "var(--loop)" })).toThrow("aliases too deeply");
    expect(() => resolveLength("3em", tokens)).toThrow('Unsupported length "3em"');
  });
});

describe("parseLinearGradient", () => {
  it("reads keyword and degree angles, percent stops and transparent", () => {
    expect(parseLinearGradient("linear-gradient(to top, rgba(0, 0, 0, 0.5) 0%, transparent 100%)", {})).toEqual({
      angle: 0,
      unit: "percent",
      stops: [
        { color: "#00000080", position: 0 },
        { color: "#00000000", position: 100 },
      ],
    });
    expect(parseLinearGradient("repeating-linear-gradient(135deg, #fff 0px, #000 8px)", {})).toMatchObject({
      angle: 135,
      unit: "px",
    });
  });

  it("defaults to 180deg, and px when no stop names a unit", () => {
    expect(parseLinearGradient("linear-gradient(#fff 0, #000 0)", {})).toMatchObject({ angle: 180, unit: "px" });
  });

  it("resolves color-mix and var() stops", () => {
    const gradient = parseLinearGradient(
      "linear-gradient(to bottom, var(--c) 0, color-mix(in srgb, var(--c) 50%, transparent) 10px)",
      { c: "#000000" }
    );
    expect(gradient.stops.map((stop) => stop.color)).toEqual(["#000000FF", "#00000080"]);
  });

  it("throws on mixed units, missing positions and other gradient kinds", () => {
    expect(() => parseLinearGradient("linear-gradient(#fff 0px, #000 100%)", {})).toThrow(/mixes units/);
    expect(() => parseLinearGradient("linear-gradient(#fff, #000)", {})).toThrow(/no position/);
    expect(() => parseLinearGradient("conic-gradient(#fff 0px)", {})).toThrow(/Unsupported gradient/);
  });
});

describe("buildDesignExport", () => {
  it("stamps the format version", () => {
    expect(built.formatVersion).toBe(DESIGN_EXPORT_FORMAT_VERSION);
  });

  it("reads colours for both themes as #RRGGBBAA and keeps CSS names", () => {
    expect(built.colors.light["fg-3"]).toBe("#5C5C55FF");
    expect(built.colors.dark["fg-3"]).toBe("#9A9EA9FF");
    expect(built.colors.light.line).toBe("#14141214");
    expect(built.colors.light["fg-on-accent"]).toBe(built.colors.light["accent-fg"]);
    expect(built.colors.light["chart-1"]).toBe("#1D7AA5FF");
    expect(built.colors.light.danger).toBe(built.colors.light.destructive);
    expect(built.colors.dark.danger).toBe(built.colors.dark.destructive);
    expect(built.colors.light.destructive).not.toBe(built.colors.dark.destructive);
    expect(Object.keys(built.colors.light).some((name) => /^(fs-|fw-|font-|shadow-|radius)/.test(name))).toBe(false);
  });

  it("converts rem and calc radii to px", () => {
    expect(built.radius).toEqual({ base: 10, sm: 6, md: 8, lg: 10, xl: 14 });
  });

  it("reads text sizes, weights, scales and line height from the sources", () => {
    expect(Object.keys(built.text.sizes)).toHaveLength(TextSizeScale.length);
    expect(built.text.sizes["fs-13-5"]).toBe(13.5);
    expect(built.text.sizes["fs-9"]).toBe(9);
    expect(built.text.weights).toEqual(FontWeightScale);
    expect(built.text.scales).toEqual({ small: 1, medium: 1.125, large: 1.25 });
    expect(built.text.lineHeight).toBe(1.55);
  });

  it("parses comma-separated shadow layers per theme", () => {
    expect(built.shadows.light["shadow-3"]).toEqual([
      { x: 0, y: 24, blur: 60, spread: 0, color: "#0000001A" },
      { x: 0, y: 2, blur: 6, spread: 0, color: "#0000000A" },
    ]);
    expect(built.shadows.dark["shadow-1"][0].color).toBe("#FFFFFF05");
  });

  it("parses the cover scrims, resolving color-mix stops", () => {
    expect(built.covers.scrim).toEqual({
      angle: 0,
      unit: "percent",
      stops: [
        { color: "#000000BF", position: 0 },
        { color: "#0000001A", position: 60 },
        { color: "#00000000", position: 100 },
      ],
    });
    expect(built.covers.scrimTop.unit).toBe("px");
    expect(built.covers.scrimTop.stops[2]).toEqual({ color: "#0000008A", position: 44 });
    expect(built.covers.scrimTop.stops.at(-1)).toEqual({ color: "#00000000", position: 112 });
  });

  it("parses stripe, crosshatch, dot and none cover patterns", () => {
    expect(built.covers.patterns.slanted).toEqual({
      kind: "stripes",
      blur: 6,
      light: [{ angle: 135, color: "#00000012", band: 28, period: 56 }],
      dark: [{ angle: 135, color: "#FFFFFF12", band: 28, period: 56 }],
    });
    expect(built.covers.patterns.crosshatch.light.map((layer) => (layer as { angle: number }).angle)).toEqual([0, 90]);
    expect(built.covers.patterns.dots).toEqual({
      kind: "dots",
      blur: 0,
      light: [{ color: "#0000001A", radius: 1.5, grid: 16 }],
      dark: [{ color: "#FFFFFF1A", radius: 1.5, grid: 16 }],
    });
    expect(built.covers.patterns.none).toEqual({ kind: "none", blur: 0, light: [], dark: [] });
    expect(built.covers.defaultPattern.kind).toBe("stripes");
  });

  it("resolves Tailwind palette cover colours, tints and category chart colours", () => {
    expect(built.covers.colors["--color-indigo-400"]).toBe("#7C86FFFF");
    expect(Object.keys(built.covers.colors)).toHaveLength(9);
    expect(built.covers.tints.Tokyo.light).toMatch(/^#[0-9A-F]{8}$/);
    expect(built.covers.icons).toContain("plane");
    expect(built.colors.categories.food).toEqual({ chart: "chart-1", light: "#1D7AA5FF", dark: "#5AB7E2FF" });
  });

  it("maps status tokens", () => {
    expect(built.status.success.light).toEqual({ background: "#ECFDF5FF", foreground: "#007A55FF" });
    expect(built.status.success.dark.background).toBe(built.colors.dark["badge-success-bg"]);
    expect(built.status.sheetBackdrop).toEqual({ light: "#0000001A", dark: "#00000073" });
  });

  it("names one static TTF per weight per family", () => {
    expect(Object.keys(built.fonts)).toEqual(["heading", "body", "mono"]);
    expect(built.fonts.body.family).toBe("DM Sans");
    expect(built.fonts.body.weights.semibold).toEqual({ weight: 600, file: "DMSans-Semibold.ttf" });
    expect(built.fonts.mono.license).toBe("OFL-JetBrainsMono.txt");
  });

  it("exports the contrast pair list verbatim", () => {
    expect(built.contrast.pairs).toHaveLength(CONTRAST_PAIRS.length);
    expect(built.contrast.pairs[0]).toEqual({ fg: "fg", bg: "bg", role: "text", where: "titles, body" });
    expect(built.contrast.pairs.find((pair) => pair.layers)?.layers).toEqual(["cover-scrim-top-color"]);
  });

  it("emits no value React Native cannot parse", () => {
    expect(findUnparseableValues(built)).toEqual([]);
    const colours: string[] = [
      ...Object.values(built.colors.light),
      ...Object.values(built.colors.dark),
      ...Object.values(built.covers.colors),
    ];
    for (const colour of colours) expect(colour).toMatch(/^#[0-9A-Fa-f]{8}$/);
  });

  it("throws on an unresolvable token naming it", () => {
    expect(() => buildWith(["--fg-3: #5c5c55;", "--fg-3: var(--nope);"])).toThrow(
      "--fg-3: Token --nope is not defined"
    );
    expect(() => buildWith(["--fg-3: #5c5c55;", "--fg-3: color-mix(in oklch, red, blue);"])).toThrow(/--fg-3/);
  });

  it("throws when a size or weight token no longer matches its scale", () => {
    expect(() => buildWith([/--fs-14: [^;]+;/, "--fs-14: 15px;"])).toThrow(/--fs-14 must be calc\(14px/);
    expect(() => buildWith([/ {2}--fs-52: [^;]+;\n/, ""])).toThrow(/--fs-52 must be/);
    expect(() => buildWith(["--fw-bold: 700;", "--fw-bold: 650;"])).toThrow(/--fw-bold must be 700, found 650/);
    expect(() => buildWith([/ {2}--fw-bold: 700;\n/, ""])).toThrow(/found nothing/);
  });

  it("throws when a scale, radius, shadow or pattern source is missing or odd", () => {
    expect(() => buildWith(['html[data-font-size="large"] {', 'html[data-font-size="huge"] {'])).toThrow(
      /does not set --font-scale/
    );
    expect(() => buildWith(["line-height: 1.55;", "line-height: tall;"])).toThrow(/body line-height/);
    expect(() => buildWith(["--radius-sm: calc(var(--radius) - 4px);", "--radius-sm: 1vw;"])).toThrow(
      /Unsupported length/
    );
    expect(() =>
      buildWith(["--shadow-1: 0 1px 0 rgba(0, 0, 0, 0.02), 0 1px 2px rgba(0, 0, 0, 0.04);", "--shadow-1: 0 1px;"])
    ).toThrow(/Unsupported box-shadow/);
    expect(() => buildWith([".cover-pattern-slanted {", ".cover-pattern-diagonal {"])).toThrow(
      /no rule ".cover-pattern-slanted"/
    );
    expect(() =>
      buildWith([
        /\.cover-pattern-vertical \{\n {2}background: repeating-linear-gradient\(\n {4}90deg,/,
        ".cover-pattern-vertical {\n  background: repeating-linear-gradient(\n    90deg,\n    rgba(0, 0, 0, 0.5) 0px,\n    rgba(0, 0, 0, 0.5) 5px,\n    transparent 10px,\n    transparent 20px,\n    transparent 30px,\n    transparent 40px,",
      ])
    ).toThrow(/Unsupported stripe pattern/);
  });

  it("throws when the Tailwind palette lacks a cover colour", () => {
    expect(() => buildDesignExport({ css, tailwindTheme: "" })).toThrow(
      "Tailwind theme does not define --color-indigo-400"
    );
  });

  it("reads a final declaration without a trailing semicolon", () => {
    expect(() =>
      buildWith(["line-height: 1.55;\n    min-height: 100vh;", "min-height: 100vh;\n    line-height: 1.55"])
    ).not.toThrow();
    expect(findUnparseableValues({ where: "Remove reminder", size: "1rem", pct: "50%" })).toEqual(["size", "pct"]);
  });

  it("fails loudly when a value escapes into the export unresolved", () => {
    expect(() => buildWith(["--cover-light: #ffffff;", "--cover-light: 50%;"])).toThrow();
  });
});

describe("dark theme and key parity", () => {
  it("carries a dark-only cover pattern value and leaves light unchanged", () => {
    const pattern = built.covers.patterns.horizontal;
    expect(pattern.dark[0]).not.toEqual(pattern.light[0]);
    const changed = buildWith([
      /\.dark \.cover-pattern-horizontal \{[\s\S]*?\n\}/,
      ".dark .cover-pattern-horizontal {\n  background: repeating-linear-gradient(0deg, rgba(1, 2, 3, 0.5) 0px, rgba(1, 2, 3, 0.5) 28px, transparent 28px, transparent 56px);\n}",
    ]);
    expect(changed.covers.patterns.horizontal.dark[0]).toMatchObject({ color: "#01020380" });
    expect(changed.covers.patterns.horizontal.light).toEqual(pattern.light);
  });

  it("throws on a .dark cover rule it does not map", () => {
    expect(() =>
      buildDesignExport({ css: `${css}\n.dark .cover-pattern-wavy { filter: none; }`, tailwindTheme })
    ).toThrow(".dark .cover-pattern-wavy");
  });

  it("throws when .dark overrides a scrim, directly or through a token it uses", () => {
    const direct = css.replace(
      /\.dark \{/,
      ".dark {\n  --cover-scrim: linear-gradient(to top, #000000 0%, transparent 100%);"
    );
    expect(() => buildDesignExport({ css: direct, tailwindTheme })).toThrow(".dark changes --cover-scrim");
    const indirect = css.replace(/\.dark \{/, ".dark {\n  --cover-scrim-top-color: rgba(9, 9, 9, 0.6);");
    expect(() => buildDesignExport({ css: indirect, tailwindTheme })).toThrow(".dark changes --cover-scrim-top");
  });

  it("exports the same colour keys for light and dark", () => {
    expect(findColorKeyGaps(built.colors.light, built.colors.dark)).toEqual([]);
  });

  it("names a key one theme lacks", () => {
    expect(findColorKeyGaps({ a: "#000", b: "#000" }, { a: "#000" })).toEqual(["dark is missing --b"]);
    expect(findColorKeyGaps({ a: "#000" }, { a: "#000", c: "#000" })).toEqual(["light is missing --c"]);
  });

  it("fails the build for a token that exists only under .dark", () => {
    const darkOnly = css.replace(/\.dark \{/, ".dark {\n  --only-dark: #123456;");
    expect(() => buildDesignExport({ css: darkOnly, tailwindTheme })).toThrow("light is missing --only-dark");
  });
});

describe("findUnparseableValues", () => {
  it("flags every forbidden form with its path", () => {
    const flagged = findUnparseableValues({
      a: "var(--x)",
      b: ["oklch(1 0 0)", "hsl(0 0% 0%)"],
      c: { d: "color-mix(in srgb, red, blue)", e: "calc(1px + 2px)", f: "1rem", g: "50%" },
      ok: "#000000FF",
      number: 4,
    });
    expect(flagged).toEqual(["a", "b[0]", "b[1]", "c.d", "c.e", "c.f", "c.g"]);
  });
});

describe("drift detection helpers", () => {
  it("finds the first differing path in objects and arrays", () => {
    expect(findFirstDifference({ a: { b: [1, 2] } }, { a: { b: [1, 2] } })).toBeUndefined();
    expect(findFirstDifference({ a: { b: [1, 2] } }, { a: { b: [1, 3] } })).toBe("a.b[1]: committed 2, sources give 3");
    expect(findFirstDifference({ a: 1 }, { a: 1, b: 2 })).toBe("b: committed missing, sources give 2");
    expect(findFirstDifference("x", "y")).toBe('(root): committed "x", sources give "y"');
    expect(findFirstDifference([1], { 0: 1 })).toContain("(root)");
  });

  it("names the key and the regenerate command", () => {
    const message = describeDrift(
      { colors: { light: { "fg-3": "#5C5C55FF" } } },
      { colors: { light: { "fg-3": "#000000FF" } } }
    );
    expect(message).toContain("colors.light.fg-3");
    expect(message).toContain("npm run design:export");
    expect(describeDrift({ a: 1 }, { a: 1 })).toBeUndefined();
  });
});

describe("design/tokens.json drift", () => {
  it("equals what the live sources build, byte for byte", () => {
    const committed = JSON.parse(committedText);
    expect(describeDrift(committed, built)).toBeUndefined();
    expect(committedText).toBe(serializeDesignExport(built));
  });

  it("fails naming the token when --fg-3 changes without a regenerate", () => {
    const drifted = buildWith(["--fg-3: #5c5c55;", "--fg-3: #111111;"]);
    expect(describeDrift(JSON.parse(committedText), drifted)).toMatch(/colors\.light\.fg-3.*npm run design:export/);
  });

  it("fails when a cover colour, tint or chart colour source changes", () => {
    const drifted = buildWith(["--chart-3: hsl(271 55% 45%);", "--chart-3: hsl(10 55% 45%);"]);
    expect(describeDrift(JSON.parse(committedText), drifted)).toContain("chart-3");
    const tinted = buildDesignExport({
      css,
      tailwindTheme: tailwindTheme.replace(/--color-indigo-400:[^;]+;/, "--color-indigo-400: #000000;"),
    });
    expect(describeDrift(JSON.parse(committedText), tinted)).toContain("--color-indigo-400");
  });
});

describe("design/tokens.schema.json", () => {
  const validate = new Ajv({ allErrors: true }).compile(schema);

  it("accepts the committed export", () => {
    const valid = validate(JSON.parse(committedText));
    expect(validate.errors?.map((error) => `${error.dataPath} ${error.message}`) ?? []).toEqual([]);
    expect(valid).toBe(true);
  });

  it("pins formatVersion and rejects a bad colour with its path", () => {
    expect(schema.properties.formatVersion.const).toBe(DESIGN_EXPORT_FORMAT_VERSION);
    const broken = JSON.parse(committedText);
    broken.colors.light.fg = "#fff";
    expect(validate(broken)).toBe(false);
    expect(validate.errors?.some((error) => error.dataPath.includes("fg"))).toBe(true);
  });

  it("rejects a different formatVersion and a missing section", () => {
    const wrongVersion = { ...JSON.parse(committedText), formatVersion: 2 };
    expect(validate(wrongVersion)).toBe(false);
    const withoutFonts = JSON.parse(committedText);
    delete withoutFonts.fonts;
    expect(validate(withoutFonts)).toBe(false);
  });

  it.each([
    ["a top-level section", (data: DesignExport) => delete (data as Partial<DesignExport>).contrast, "contrast"],
    [
      "a nested section",
      (data: DesignExport) => delete (data.status as Partial<DesignExport["status"]>).sheetBackdrop,
      "sheetBackdrop",
    ],
    ["a core light colour", (data: DesignExport) => delete data.colors.light["fg-4"], "fg-4"],
    ["a core dark colour", (data: DesignExport) => delete data.colors.dark.surface, "surface"],
    ["a font weight", (data: DesignExport) => delete data.fonts.body.weights.bold, "bold"],
  ])("rejects %s missing, naming it in the error", (_label, remove, name) => {
    const broken = JSON.parse(committedText) as DesignExport;
    remove(broken);
    expect(validate(broken)).toBe(false);
    expect(JSON.stringify(validate.errors)).toContain(name);
  });

  it("accepts contrast pairs carrying bgAlpha and themes, and rejects out-of-range values", () => {
    const committed = JSON.parse(committedText) as DesignExport;
    expect(committed.contrast.pairs.some((pair) => pair.bgAlpha !== undefined && pair.themes)).toBe(true);
    expect(validate(committed)).toBe(true);
    const withPair = (change: Record<string, unknown>) => {
      const data = JSON.parse(committedText) as DesignExport;
      Object.assign(data.contrast.pairs[0], change);
      return data;
    };
    expect(validate(withPair({ bgAlpha: 2 }))).toBe(false);
    expect(validate(withPair({ bgAlpha: 0 }))).toBe(false);
    expect(validate(withPair({ themes: [] }))).toBe(false);
    expect(validate(withPair({ themes: ["night"] }))).toBe(false);
  });
});

describe("design/fonts", () => {
  const fontsDir = join(ROOT, "design", "fonts");
  const SFNT_HEADERS = ["00010000", "74727565", "4f54544f"];

  it("holds one TTF per weight for each family and each licence", () => {
    const missing: string[] = [];
    for (const { role } of DESIGN_FONT_FAMILIES) {
      const font = built.fonts[role];
      if (!existsSync(join(fontsDir, font.license))) missing.push(font.license);
      expect(Object.keys(font.weights)).toEqual(Object.keys(FontWeightScale));
      for (const { file } of Object.values(font.weights)) {
        if (!existsSync(join(fontsDir, file))) missing.push(file);
      }
    }
    expect(missing, `Missing in design/fonts: ${missing.join(", ")} (run npm run design:fonts)`).toEqual([]);
  });

  it("has a valid sfnt header on every font file", () => {
    for (const { role } of DESIGN_FONT_FAMILIES) {
      for (const { file } of Object.values(built.fonts[role].weights)) {
        const header = readFileSync(join(fontsDir, file)).subarray(0, 4).toString("hex");
        expect(SFNT_HEADERS, `${file} is not a TrueType file`).toContain(header);
      }
    }
  });

  it("holds static instances whose weight class matches the declared weight", () => {
    for (const { role } of DESIGN_FONT_FAMILIES) {
      for (const [name, { file, weight }] of Object.entries(built.fonts[role].weights)) {
        const data = readFileSync(join(fontsDir, file));
        const tables = new Map<string, number>();
        for (let index = 0; index < data.readUInt16BE(4); index++) {
          const record = 12 + index * 16;
          tables.set(data.toString("latin1", record, record + 4), data.readUInt32BE(record + 8));
        }
        expect(tables.has("fvar"), `${file} is still a variable font`).toBe(false);
        const os2 = tables.get("OS/2");
        expect(os2, `${file} has no OS/2 table`).toBeDefined();
        expect(data.readUInt16BE((os2 ?? 0) + 4), `${file} weight class for ${name}`).toBe(weight);
      }
    }
  });

  it("carries the OFL text in each licence file", () => {
    for (const { role } of DESIGN_FONT_FAMILIES) {
      expect(readFileSync(join(fontsDir, built.fonts[role].license), "utf8")).toContain("SIL OPEN FONT LICENSE");
    }
  });
});
