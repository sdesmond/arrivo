/**
 * Builds `design/tokens.json`: the design tokens arrivo-mobile copies from a tagged release.
 *
 * The web keeps its tokens in CSS (`var()`, `oklch()`, `hsl()`, `color-mix()`, `rem`, `calc()`),
 * TS constants and Tailwind variables. React Native parses none of that, so every value is
 * resolved here to sRGB `#RRGGBBAA` and unscaled px numbers. Pure: takes the CSS text, returns data.
 * `design-export.test.ts` rebuilds it from the live sources and fails when `design/tokens.json` differs.
 */
import { CATEGORY_CHART_COLORS } from "./budget";
import { CONTRAST_PAIRS } from "./contrast-pairs";
import { CONTRAST_THRESHOLD, Theme, parseColor, readTokens, toHex8, type Rgba, type TokenMap } from "./contrast";
import { FontWeightScale, TextSizeScale } from "./size-tokens";
import { TRIP_TINTS } from "./trip-tints";
import { GRAPHIC_COVER_COLORS, GRAPHIC_COVER_ICONS, GRAPHIC_COVER_PATTERNS } from "./utils";

/** Bump when the shape of the export changes (a new, removed or renamed section or key). */
export const DESIGN_EXPORT_FORMAT_VERSION = 1;

/** Browser default root font size: what one `rem` is worth in px. */
const ROOT_FONT_SIZE_PX = 16;

export const DESIGN_FONT_FAMILIES = [
  { role: "heading", family: "Manrope", fileStem: "Manrope" },
  { role: "body", family: "DM Sans", fileStem: "DMSans" },
  { role: "mono", family: "JetBrains Mono", fileStem: "JetBrainsMono" },
] as const;

export type DesignFontRole = (typeof DESIGN_FONT_FAMILIES)[number]["role"];

export interface DesignGradientStop {
  color: string;
  position: number;
}

export interface DesignGradient {
  /** CSS gradient angle in degrees: 0 points up, 90 right, 180 down. */
  angle: number;
  /** What `position` counts: px from the start, or percent of the gradient line. */
  unit: "px" | "percent";
  stops: DesignGradientStop[];
}

export interface DesignShadowLayer {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
}

export interface DesignStripeLayer {
  angle: number;
  color: string;
  band: number;
  period: number;
}

export interface DesignDotLayer {
  color: string;
  radius: number;
  grid: number;
}

export interface DesignCoverPattern {
  kind: "stripes" | "dots" | "none";
  blur: number;
  light: (DesignStripeLayer | DesignDotLayer)[];
  dark: (DesignStripeLayer | DesignDotLayer)[];
}

export interface DesignFontWeight {
  weight: number;
  file: string;
}

export interface DesignFont {
  family: string;
  license: string;
  weights: Record<string, DesignFontWeight>;
}

export interface DesignExport {
  formatVersion: number;
  colors: {
    light: Record<string, string>;
    dark: Record<string, string>;
    categories: Record<string, { chart: string; light: string; dark: string }>;
  };
  text: {
    sizes: Record<string, number>;
    weights: Record<string, number>;
    scales: { small: number; medium: number; large: number };
    lineHeight: number;
  };
  radius: Record<"base" | "sm" | "md" | "lg" | "xl", number>;
  shadows: { light: Record<string, DesignShadowLayer[]>; dark: Record<string, DesignShadowLayer[]> };
  status: {
    success: { light: { background: string; foreground: string }; dark: { background: string; foreground: string } };
    sheetBackdrop: { light: string; dark: string };
  };
  covers: {
    colors: Record<string, string>;
    patterns: Record<string, DesignCoverPattern>;
    defaultPattern: DesignCoverPattern;
    icons: string[];
    scrim: DesignGradient;
    scrimTop: DesignGradient;
    tints: Record<string, { hue: number; light: string; dark: string }>;
  };
  fonts: Record<DesignFontRole, DesignFont>;
  contrast: {
    thresholds: Record<string, number>;
    pairs: {
      fg: string;
      bg: string;
      layers?: string[];
      bgAlpha?: number;
      themes?: string[];
      role: string;
      where: string;
    }[];
  };
}

export interface DesignExportSources {
  /** Text of `src/app/globals.css`. */
  css: string;
  /** Text of Tailwind's `theme.css` (the palette `graphic:` cover colours come from). */
  tailwindTheme: string;
}

// ---------------------------------------------------------------------------------------------
// CSS reading

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.\\^$*+?()[\]{}|]/g, "\\$&");
}

/** Declarations (`name: value`) of the first rule with this exact selector. Empty when the rule is absent. */
function readRule(css: string, selector: string): Record<string, string> {
  const rule = new RegExp(`(?:^|[};])\\s*${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`).exec(stripComments(css));
  const declarations: Record<string, string> = {};
  if (!rule) return declarations;
  for (const match of rule[1].matchAll(/([\w-]+)\s*:\s*([^;]+)(?:;|$)/g)) {
    declarations[match[1]] = match[2].trim();
  }
  return declarations;
}

function requireRule(css: string, selector: string): Record<string, string> {
  const declarations = readRule(css, selector);
  if (Object.keys(declarations).length === 0) throw new Error(`globals.css has no rule "${selector}"`);
  return declarations;
}

/** Splits at top-level commas or whitespace, leaving anything inside parentheses together. */
function splitTopLevel(value: string, separator: "," | " "): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    const isSeparator = depth === 0 && (separator === "," ? char === "," : /\s/.test(char));
    if (isSeparator) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function functionArgs(value: string, name: string): string[] | undefined {
  const match = new RegExp(`^${escapeRegExp(name)}\\(([\\s\\S]*)\\)$`).exec(value.trim());
  return match ? splitTopLevel(match[1], ",") : undefined;
}

function toNumber(raw: string, context: string): number {
  const value = Number.parseFloat(raw);
  if (Number.isNaN(value)) throw new Error(`Unparseable number "${raw}" in ${context}`);
  return value;
}

// ---------------------------------------------------------------------------------------------
// Values

const TRANSPARENT: Rgba = { r: 0, g: 0, b: 0, a: 0 };
const MAX_ALIAS_DEPTH = 10;

/** Resolves a CSS colour (`var()` aliases, `color-mix(in srgb, C p%, transparent)`, `transparent`, any colour `parseColor` reads). */
export function resolveColor(value: string, tokens: TokenMap, depth = 0): Rgba {
  const trimmed = value.trim();
  if (trimmed === "transparent") return TRANSPARENT;
  const alias = /^var\(\s*--([\w-]+)\s*\)$/.exec(trimmed);
  if (alias) {
    const target = tokens[alias[1]];
    if (target === undefined) throw new Error(`Token --${alias[1]} is not defined`);
    if (depth >= MAX_ALIAS_DEPTH) throw new Error(`Token --${alias[1]} aliases too deeply`);
    return resolveColor(target, tokens, depth + 1);
  }
  const mix = functionArgs(trimmed, "color-mix");
  if (mix) {
    const share =
      mix.length === 3 && mix[0] === "in srgb" && mix[2] === "transparent" ? /^(.+)\s+([\d.]+)%$/.exec(mix[1]) : null;
    if (!share) throw new Error(`Unsupported color-mix "${value}": only "in srgb, <colour> N%, transparent" is read`);
    const color = resolveColor(share[1], tokens, depth + 1);
    return { ...color, a: color.a * (toNumber(share[2], value) / 100) };
  }
  return parseColor(trimmed);
}

function hex(value: string, tokens: TokenMap): string {
  return toHex8(resolveColor(value, tokens));
}

/** Resolves a CSS length (`px`, `rem`, `var(--x)`, `calc(A + B)`, `calc(A - B)`) to px. */
export function resolveLength(value: string, tokens: TokenMap, depth = 0): number {
  const trimmed = value.trim();
  const px = /^(-?[\d.]+)px$/.exec(trimmed);
  if (px) return toNumber(px[1], value);
  const rem = /^(-?[\d.]+)rem$/.exec(trimmed);
  if (rem) return toNumber(rem[1], value) * ROOT_FONT_SIZE_PX;
  if (trimmed === "0") return 0;
  const alias = /^var\(\s*--([\w-]+)\s*\)$/.exec(trimmed);
  if (alias) {
    const target = tokens[alias[1]];
    if (target === undefined) throw new Error(`Token --${alias[1]} is not defined`);
    if (depth >= MAX_ALIAS_DEPTH) throw new Error(`Token --${alias[1]} aliases too deeply`);
    return resolveLength(target, tokens, depth + 1);
  }
  const calc = /^calc\(\s*(.+?)\s+([+-])\s+(.+?)\s*\)$/.exec(trimmed);
  if (calc) {
    const left = resolveLength(calc[1], tokens, depth + 1);
    const right = resolveLength(calc[3], tokens, depth + 1);
    return calc[2] === "+" ? left + right : left - right;
  }
  throw new Error(`Unsupported length "${value}"`);
}

function parseGradientAngle(raw: string): number | undefined {
  const keyword: Record<string, number> = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270 };
  if (raw in keyword) return keyword[raw];
  const degrees = /^(-?[\d.]+)deg$/.exec(raw);
  return degrees ? Number.parseFloat(degrees[1]) : undefined;
}

interface RawStop {
  color: string;
  position: number;
  unit?: "px" | "percent";
}

function parseStop(raw: string, tokens: TokenMap): RawStop {
  const match = /^([\s\S]*?)\s+(-?[\d.]+)(px|%)?$/.exec(raw.trim());
  if (!match) throw new Error(`Gradient stop "${raw}" has no position`);
  return {
    color: hex(match[1], tokens),
    position: toNumber(match[2], raw),
    unit: match[3] === undefined ? undefined : match[3] === "px" ? "px" : "percent",
  };
}

function unitOf(stops: RawStop[], value: string): "px" | "percent" {
  const units = new Set(stops.flatMap((stop) => (stop.unit ? [stop.unit] : [])));
  if (units.size > 1) throw new Error(`Gradient mixes units: ${value}`);
  return [...units][0] ?? "px";
}

/** Parses `linear-gradient()` / `repeating-linear-gradient()` into an angle and positioned hex stops. */
export function parseLinearGradient(value: string, tokens: TokenMap): DesignGradient {
  const args = functionArgs(value, "linear-gradient") ?? functionArgs(value, "repeating-linear-gradient");
  if (!args) throw new Error(`Unsupported gradient "${value}"`);
  const angle = parseGradientAngle(args[0]);
  const stops = (angle === undefined ? args : args.slice(1)).map((stop) => parseStop(stop, tokens));
  return {
    angle: angle ?? 180,
    unit: unitOf(stops, value),
    stops: stops.map(({ color, position }) => ({ color, position })),
  };
}

function parseShadow(value: string, tokens: TokenMap): DesignShadowLayer[] {
  return splitTopLevel(value, ",").map((layer) => {
    const parts = splitTopLevel(layer, " ");
    const color = parts.find((part) => !/^-?[\d.]+(px)?$/.test(part));
    const lengths = parts.filter((part) => part !== color);
    if (!color || lengths.length < 3 || lengths.length > 4) throw new Error(`Unsupported box-shadow layer "${layer}"`);
    const [offsetX, offsetY, blur, spread = 0] = lengths.map((length) => resolveLength(length, tokens));
    return { x: offsetX, y: offsetY, blur, spread, color: hex(color, tokens) };
  });
}

// ---------------------------------------------------------------------------------------------
// Sections

/** Cover rules the export maps: the default stripes and each graphic pattern, with their `.dark` variants. */
const MAPPED_COVER_CLASSES = new Set([
  "cover-stripes",
  ...GRAPHIC_COVER_PATTERNS.map((pattern) => `cover-pattern-${pattern}`),
]);

/** Throws on a `.dark .cover-*` rule the export has no place for, so a dark-only value cannot go missing silently. */
function assertDarkCoverRulesMapped(css: string): void {
  for (const match of stripComments(css).matchAll(/\.dark\s+\.(cover-[\w-]+)/g)) {
    if (!MAPPED_COVER_CLASSES.has(match[1])) {
      throw new Error(`globals.css has a ".dark .${match[1]}" rule the design export does not map`);
    }
  }
}

/** Keys present in one theme's colours but not the other, as "dark is missing --key" / "light is missing --key" messages. */
export function findColorKeyGaps(light: Record<string, string>, dark: Record<string, string>): string[] {
  return [
    ...Object.keys(light)
      .filter((key) => !(key in dark))
      .map((key) => `dark is missing --${key}`),
    ...Object.keys(dark)
      .filter((key) => !(key in light))
      .map((key) => `light is missing --${key}`),
  ];
}

const NON_COLOR_TOKEN = /^(font-|fs-|fw-|shadow-|radius$)|^cover-scrim(-top)?$/;

function buildColors(tokens: TokenMap): Record<string, string> {
  const colors: Record<string, string> = {};
  for (const [name, value] of Object.entries(tokens)) {
    if (NON_COLOR_TOKEN.test(name)) continue;
    try {
      colors[name] = hex(value, tokens);
    } catch (error) {
      throw new Error(`Token --${name}: ${(error as Error).message}`, { cause: error });
    }
  }
  return colors;
}

function buildCategories(light: TokenMap, dark: TokenMap): DesignExport["colors"]["categories"] {
  const categories: DesignExport["colors"]["categories"] = {};
  for (const [category, reference] of Object.entries(CATEGORY_CHART_COLORS)) {
    const token = /^var\(--([\w-]+)\)$/.exec(reference)?.[1];
    if (!token) throw new Error(`Category colour "${reference}" is not a var(--token)`);
    categories[category] = { chart: token, light: hex(reference, light), dark: hex(reference, dark) };
  }
  return categories;
}

function tokenName(scaleValue: number): string {
  return `fs-${String(scaleValue).replace(".", "-")}`;
}

function buildText(css: string, light: TokenMap): DesignExport["text"] {
  const sizes: Record<string, number> = {};
  for (const size of TextSizeScale) {
    const name = tokenName(size);
    const declared = light[name];
    const match =
      declared === undefined ? null : /^calc\(\s*([\d.]+)px\s*\*\s*var\(--font-scale\)\s*\)$/.exec(declared);
    if (!match || Number.parseFloat(match[1]) !== size) {
      throw new Error(`--${name} must be calc(${size}px * var(--font-scale)), found ${declared ?? "nothing"}`);
    }
    sizes[name] = size;
  }
  const weights: Record<string, number> = {};
  for (const [name, weight] of Object.entries(FontWeightScale)) {
    if (light[`fw-${name}`] !== String(weight)) {
      throw new Error(`--fw-${name} must be ${weight}, found ${light[`fw-${name}`] ?? "nothing"}`);
    }
    weights[name] = weight;
  }
  const scaleOf = (declarations: Record<string, string>, selector: string): number => {
    const raw = declarations["--font-scale"];
    if (raw === undefined) throw new Error(`${selector} does not set --font-scale`);
    return toNumber(raw, selector);
  };
  const body = requireRule(css, "body");
  return {
    sizes,
    weights,
    scales: {
      small: scaleOf(readRule(css, 'html[data-font-size="small"]'), 'html[data-font-size="small"]'),
      medium: toNumber(light["font-scale"] ?? "", ":root --font-scale"),
      large: scaleOf(readRule(css, 'html[data-font-size="large"]'), 'html[data-font-size="large"]'),
    },
    lineHeight: toNumber(body["line-height"] ?? "", "body line-height"),
  };
}

function buildRadius(css: string, light: TokenMap): DesignExport["radius"] {
  const theme = readRule(css, "@theme inline");
  const resolve = (name: string): number => resolveLength(theme[`--radius-${name}`] ?? "", light);
  return {
    base: resolveLength(light.radius ?? "", light),
    sm: resolve("sm"),
    md: resolve("md"),
    lg: resolve("lg"),
    xl: resolve("xl"),
  };
}

function buildShadows(tokens: TokenMap): Record<string, DesignShadowLayer[]> {
  const shadows: Record<string, DesignShadowLayer[]> = {};
  for (const [name, value] of Object.entries(tokens)) {
    if (name.startsWith("shadow-")) shadows[name] = parseShadow(value, tokens);
  }
  if (Object.keys(shadows).length === 0) throw new Error("globals.css defines no --shadow-* tokens");
  return shadows;
}

function parseCoverLayers(declarations: Record<string, string>, tokens: TokenMap): DesignCoverPattern["light"] {
  const radial = declarations["background-image"];
  if (radial !== undefined) {
    const args = functionArgs(radial, "radial-gradient");
    if (!args || args.length !== 3 || args[0] !== "circle") throw new Error(`Unsupported dot pattern "${radial}"`);
    const stop = parseStop(args[1], tokens);
    const grid = toNumber((declarations["background-size"] ?? "").split(/\s+/)[0], "background-size");
    return [{ color: stop.color, radius: stop.position, grid }];
  }
  const background = declarations.background;
  if (background === undefined) throw new Error("Cover pattern has no background");
  return splitTopLevel(background, ",").map((layer) => {
    const gradient = parseLinearGradient(layer, tokens);
    const [first, second, , last] = gradient.stops;
    if (gradient.unit !== "px" || gradient.stops.length !== 4 || first.color !== second.color) {
      throw new Error(`Unsupported stripe pattern "${layer}"`);
    }
    return { angle: gradient.angle, color: first.color, band: second.position, period: last.position };
  });
}

function buildPattern(css: string, selector: string, tokens: TokenMap): DesignCoverPattern {
  const light = requireRule(css, selector);
  if (light.display === "none") return { kind: "none", blur: 0, light: [], dark: [] };
  const dark = { ...light, ...readRule(css, `.dark ${selector}`) };
  const blur = /^blur\(\s*([\d.]+)px\s*\)$/.exec(light.filter ?? "");
  const lightLayers = parseCoverLayers(light, tokens);
  return {
    kind: light["background-image"] !== undefined ? "dots" : "stripes",
    blur: blur ? Number.parseFloat(blur[1]) : 0,
    light: lightLayers,
    dark: parseCoverLayers(dark, tokens),
  };
}

function buildCoverColors(tailwindTheme: string): Record<string, string> {
  const colors: Record<string, string> = {};
  for (const reference of GRAPHIC_COVER_COLORS) {
    const name = /^var\((--[\w-]+)\)$/.exec(reference)?.[1];
    if (!name) throw new Error(`Cover colour "${reference}" is not a var(--token)`);
    const declared = new RegExp(`${escapeRegExp(name)}\\s*:\\s*([^;]+);`).exec(tailwindTheme);
    if (!declared) throw new Error(`Tailwind theme does not define ${name}`);
    colors[name] = toHex8(parseColor(declared[1]));
  }
  return colors;
}

function buildStatus(light: Record<string, string>, dark: Record<string, string>): DesignExport["status"] {
  const pick = (colors: Record<string, string>, name: string): string => {
    const value = colors[name];
    if (value === undefined) throw new Error(`Token --${name} is not defined`);
    return value;
  };
  const success = (colors: Record<string, string>): { background: string; foreground: string } => ({
    background: pick(colors, "badge-success-bg"),
    foreground: pick(colors, "badge-success-fg"),
  });
  return {
    success: { light: success(light), dark: success(dark) },
    sheetBackdrop: { light: pick(light, "overlay-scrim"), dark: pick(dark, "overlay-scrim") },
  };
}

function buildFonts(): DesignExport["fonts"] {
  const label = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);
  const fonts = {} as DesignExport["fonts"];
  for (const { role, family, fileStem } of DESIGN_FONT_FAMILIES) {
    const weights: Record<string, DesignFontWeight> = {};
    for (const [name, weight] of Object.entries(FontWeightScale)) {
      weights[name] = { weight, file: `${fileStem}-${label(name)}.ttf` };
    }
    fonts[role] = { family, license: `OFL-${fileStem}.txt`, weights };
  }
  return fonts;
}

function buildTints(): DesignExport["covers"]["tints"] {
  const tints: DesignExport["covers"]["tints"] = {};
  for (const [name, tint] of Object.entries(TRIP_TINTS)) {
    tints[name] = { hue: tint.hue, light: toHex8(parseColor(tint.light)), dark: toHex8(parseColor(tint.dark)) };
  }
  return tints;
}

const UNPARSEABLE = /var\(|oklch\(|hsl\(|color-mix\(|calc\(|\d\s*rem\b|\d\s*%/;

/** Paths of every string value React Native could not read as-is (CSS functions, `rem`, `%`). */
export function findUnparseableValues(value: unknown, path = ""): string[] {
  if (typeof value === "string") return UNPARSEABLE.test(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => findUnparseableValues(item, `${path}[${index}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => findUnparseableValues(item, path ? `${path}.${key}` : key));
  }
  return [];
}

/** Builds the design export from the stylesheet and the Tailwind palette. Throws on anything it cannot resolve. */
export function buildDesignExport({ css, tailwindTheme }: DesignExportSources): DesignExport {
  const lightTokens = readTokens(css, Theme.Light);
  const darkTokens = readTokens(css, Theme.Dark);
  const light = buildColors(lightTokens);
  const dark = buildColors(darkTokens);
  const parity = findColorKeyGaps(light, dark);
  if (parity.length > 0) throw new Error(`Light and dark colours differ in keys: ${parity.join("; ")}`);
  assertDarkCoverRulesMapped(css);
  const scrim = (name: string): DesignGradient => {
    const value = lightTokens[name];
    if (value === undefined) throw new Error(`Token --${name} is not defined`);
    const gradient = parseLinearGradient(value, lightTokens);
    // The export has one scrim per cover, so a dark theme that changes it has nowhere to land.
    if (JSON.stringify(parseLinearGradient(darkTokens[name] ?? value, darkTokens)) !== JSON.stringify(gradient)) {
      throw new Error(
        `.dark changes --${name} (or a token it uses); the design export carries one scrim for both themes`
      );
    }
    return gradient;
  };
  const graphicPatterns: Record<string, DesignCoverPattern> = {};
  for (const pattern of GRAPHIC_COVER_PATTERNS) {
    graphicPatterns[pattern] = buildPattern(css, `.cover-pattern-${pattern}`, lightTokens);
  }

  const result: DesignExport = {
    formatVersion: DESIGN_EXPORT_FORMAT_VERSION,
    colors: { light, dark, categories: buildCategories(lightTokens, darkTokens) },
    text: buildText(css, lightTokens),
    radius: buildRadius(css, lightTokens),
    shadows: { light: buildShadows(lightTokens), dark: buildShadows(darkTokens) },
    status: buildStatus(light, dark),
    covers: {
      colors: buildCoverColors(tailwindTheme),
      patterns: graphicPatterns,
      defaultPattern: buildPattern(css, ".cover-stripes", lightTokens),
      icons: [...GRAPHIC_COVER_ICONS],
      scrim: scrim("cover-scrim"),
      scrimTop: scrim("cover-scrim-top"),
      tints: buildTints(),
    },
    fonts: buildFonts(),
    contrast: {
      thresholds: { ...CONTRAST_THRESHOLD },
      pairs: CONTRAST_PAIRS.map((pair) => ({
        fg: pair.fg,
        bg: pair.bg,
        ...(pair.layers ? { layers: [...pair.layers] } : {}),
        ...(pair.bgAlpha === undefined ? {} : { bgAlpha: pair.bgAlpha }),
        ...(pair.themes ? { themes: [...pair.themes] } : {}),
        role: pair.role,
        where: pair.where,
      })),
    },
  };

  const unparseable = findUnparseableValues(result);
  if (unparseable.length > 0)
    throw new Error(`Export holds values React Native cannot parse at: ${unparseable.join(", ")}`);
  return result;
}

/** The exact bytes written to `design/tokens.json`. */
export function serializeDesignExport(data: DesignExport): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

function describeValue(value: unknown): string {
  return value === undefined ? "missing" : JSON.stringify(value);
}

/** Path and values of the first difference between two exports, or `undefined` when equal. */
export function findFirstDifference(committed: unknown, rebuilt: unknown, path = ""): string | undefined {
  const isContainer = (value: unknown): value is object => typeof value === "object" && value !== null;
  if (isContainer(committed) && isContainer(rebuilt) && Array.isArray(committed) === Array.isArray(rebuilt)) {
    const keys = new Set([...Object.keys(committed), ...Object.keys(rebuilt)]);
    for (const key of keys) {
      const child = Array.isArray(committed) ? `${path}[${key}]` : path ? `${path}.${key}` : key;
      const difference = findFirstDifference(
        (committed as Record<string, unknown>)[key],
        (rebuilt as Record<string, unknown>)[key],
        child
      );
      if (difference) return difference;
    }
    return undefined;
  }
  if (committed === rebuilt) return undefined;
  return `${path || "(root)"}: committed ${describeValue(committed)}, sources give ${describeValue(rebuilt)}`;
}

/** Message for the drift test: the differing key and the command that fixes it. */
export function describeDrift(committed: unknown, rebuilt: unknown): string | undefined {
  const difference = findFirstDifference(committed, rebuilt);
  return difference
    ? `design/tokens.json is out of date at ${difference}. Run \`npm run design:export\` and commit the result.`
    : undefined;
}
