/**
 * WCAG contrast math over the real design tokens in `globals.css`.
 * Pure: takes CSS text and returns ratios. The pair list lives in `contrast-pairs.ts`.
 */

export interface Rgba {
  /** 0–255 */
  r: number;
  /** 0–255 */
  g: number;
  /** 0–255 */
  b: number;
  /** 0–1 */
  a: number;
}

export const Theme = { Light: "light", Dark: "dark" } as const;
export type Theme = (typeof Theme)[keyof typeof Theme];

export const ContrastRole = { Text: "text", Large: "large", Ui: "ui" } as const;
export type ContrastRole = (typeof ContrastRole)[keyof typeof ContrastRole];

/** WCAG 1.4.3 (text 4.5:1, large text 3:1) and 1.4.11 (icons and UI boundaries 3:1). */
export const CONTRAST_THRESHOLD: Record<ContrastRole, number> = {
  text: 4.5,
  large: 3,
  ui: 3,
};

export interface ContrastPair {
  /** Token name without `--`. */
  fg: string;
  /** Token name without `--`. */
  bg: string;
  role: ContrastRole;
  /** Where the pair appears, for failure messages and the design export. */
  where: string;
  /** Tokens composited, in order, over `bg` before measuring (scrims). */
  layers?: string[];
  /** Multiplies the alpha of `bg`, for a tint such as `bg-destructive/10` that has no token of its own. */
  bgAlpha?: number;
  /** Themes the pair appears in; omitted means both. */
  themes?: Theme[];
}

export interface PairResult {
  pair: ContrastPair;
  theme: Theme;
  /** Token the translucent background was composited over, when it needed one. */
  backdrop?: string;
  ratio: number;
  required: number;
  pass: boolean;
}

/** Surfaces a translucent background can sit on. */
const BACKDROP_TOKENS = ["bg", "surface"] as const;

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, value));
}

function parseAlpha(raw: string | undefined): number {
  if (raw === undefined) return 1;
  const trimmed = raw.trim();
  const value = trimmed.endsWith("%") ? Number.parseFloat(trimmed) / 100 : Number.parseFloat(trimmed);
  if (Number.isNaN(value)) throw new Error(`Unparseable alpha "${raw}"`);
  return Math.min(1, Math.max(0, value));
}

function parseHex(hex: string): Rgba {
  let digits = hex.slice(1);
  if (digits.length === 3 || digits.length === 4) {
    digits = [...digits].map((digit) => digit + digit).join("");
  }
  if ((digits.length !== 6 && digits.length !== 8) || !/^[0-9a-f]+$/i.test(digits)) {
    throw new Error(`Unparseable hex colour "${hex}"`);
  }
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
    a: digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
  };
}

/** Splits `fn(a b c / d)` or `fn(a, b, c, d)` arguments into channel strings and an optional alpha. */
function functionArguments(value: string): { channels: string[]; alpha?: string } {
  const inner = value.slice(value.indexOf("(") + 1, value.lastIndexOf(")"));
  const [channelPart, alphaPart] = inner.split("/");
  const channels = channelPart
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (alphaPart !== undefined) return { channels, alpha: alphaPart };
  if (channels.length === 4) return { channels: channels.slice(0, 3), alpha: channels[3] };
  return { channels };
}

function parseRgb(value: string): Rgba {
  const { channels, alpha } = functionArguments(value);
  if (channels.length !== 3) throw new Error(`Unparseable rgb colour "${value}"`);
  const [red, green, blue] = channels.map((channel) =>
    channel.endsWith("%") ? (Number.parseFloat(channel) / 100) * 255 : Number.parseFloat(channel)
  );
  if ([red, green, blue].some((channel) => Number.isNaN(channel))) {
    throw new Error(`Unparseable rgb colour "${value}"`);
  }
  return { r: clampByte(red), g: clampByte(green), b: clampByte(blue), a: parseAlpha(alpha) };
}

function encodeGamma(linear: number): number {
  const clamped = Math.min(1, Math.max(0, linear));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return encoded * 255;
}

function parseOklch(value: string): Rgba {
  const { channels, alpha } = functionArguments(value);
  if (channels.length !== 3) throw new Error(`Unparseable oklch colour "${value}"`);
  const lightness = channels[0].endsWith("%") ? Number.parseFloat(channels[0]) / 100 : Number.parseFloat(channels[0]);
  const chroma = Number.parseFloat(channels[1]);
  const hue = (Number.parseFloat(channels[2]) * Math.PI) / 180;
  if ([lightness, chroma, hue].some((channel) => Number.isNaN(channel))) {
    throw new Error(`Unparseable oklch colour "${value}"`);
  }
  const axisA = chroma * Math.cos(hue);
  const axisB = chroma * Math.sin(hue);
  const long = (lightness + 0.3963377774 * axisA + 0.2158037573 * axisB) ** 3;
  const medium = (lightness - 0.1055613458 * axisA - 0.0638541728 * axisB) ** 3;
  const short = (lightness - 0.0894841775 * axisA - 1.291485548 * axisB) ** 3;
  return {
    r: encodeGamma(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
    g: encodeGamma(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
    b: encodeGamma(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
    a: parseAlpha(alpha),
  };
}

function parseHsl(value: string): Rgba {
  const { channels, alpha } = functionArguments(value);
  if (channels.length !== 3) throw new Error(`Unparseable hsl colour "${value}"`);
  const hueDegrees = Number.parseFloat(channels[0]);
  const saturation = Number.parseFloat(channels[1]) / 100;
  const lightness = Number.parseFloat(channels[2]) / 100;
  if ([hueDegrees, saturation, lightness].some((channel) => Number.isNaN(channel))) {
    throw new Error(`Unparseable hsl colour "${value}"`);
  }
  const hue = (((hueDegrees % 360) + 360) % 360) / 60;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const second = chroma * (1 - Math.abs((hue % 2) - 1));
  const offset = lightness - chroma / 2;
  const sectors: [number, number, number][] = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second],
  ];
  const [red, green, blue] = sectors[Math.floor(hue) % 6];
  return {
    r: clampByte((red + offset) * 255),
    g: clampByte((green + offset) * 255),
    b: clampByte((blue + offset) * 255),
    a: parseAlpha(alpha),
  };
}

/** Parses a hex, `rgb()`/`rgba()`, `hsl()`/`hsla()` or `oklch()` colour. Throws on anything else. */
export function parseColor(value: string): Rgba {
  const trimmed = value.trim();
  if (trimmed.startsWith("#")) return parseHex(trimmed);
  if (/^rgba?\(/i.test(trimmed)) return parseRgb(trimmed);
  if (/^hsla?\(/i.test(trimmed)) return parseHsl(trimmed);
  if (/^oklch\(/i.test(trimmed)) return parseOklch(trimmed);
  throw new Error(`Unsupported colour "${value}"`);
}

/** Formats a colour as uppercase `#RRGGBBAA`, rounding and clamping each channel and the alpha. */
export function toHex8(color: Rgba): string {
  const byte = (value: number): string => Math.round(clampByte(value)).toString(16).padStart(2, "0").toUpperCase();
  return `#${byte(color.r)}${byte(color.g)}${byte(color.b)}${byte(color.a * 255)}`;
}

/** Alpha-composites `foreground` over `background` (source-over). */
export function compositeOver(foreground: Rgba, background: Rgba): Rgba {
  const alpha = foreground.a + background.a * (1 - foreground.a);
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (front: number, back: number): number =>
    (front * foreground.a + back * background.a * (1 - foreground.a)) / alpha;
  return {
    r: mix(foreground.r, background.r),
    g: mix(foreground.g, background.g),
    b: mix(foreground.b, background.b),
    a: alpha,
  };
}

function linearize(channel: number): number {
  const scaled = channel / 255;
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an opaque colour. */
export function relativeLuminance(color: Rgba): number {
  return 0.2126 * linearize(color.r) + 0.7152 * linearize(color.g) + 0.0722 * linearize(color.b);
}

/** WCAG contrast ratio. A translucent foreground is composited over the (opaque) background first. */
export function contrastRatio(foreground: Rgba, background: Rgba): number {
  const visible = foreground.a < 1 ? compositeOver(foreground, background) : foreground;
  const first = relativeLuminance(visible);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export type TokenMap = Record<string, string>;

function declarationsIn(css: string, selector: string): TokenMap {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const escaped = selector.replace(/[.\\^$*+?()[\]{}|]/g, "\\$&");
  const block = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(stripped);
  const tokens: TokenMap = {};
  if (!block) return tokens;
  for (const match of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1].slice(2)] = match[2].trim();
  }
  return tokens;
}

/** Reads the custom properties `globals.css` defines for a theme (`.dark` layers over `:root`). */
export function readTokens(css: string, theme: Theme): TokenMap {
  const root = declarationsIn(css, ":root");
  return theme === Theme.Dark ? { ...root, ...declarationsIn(css, ".dark") } : root;
}

const MAX_ALIAS_DEPTH = 10;

/** Resolves a token (following `var(--alias)` chains) to a colour. Throws naming a missing token. */
export function resolveToken(tokens: TokenMap, name: string, depth = 0): Rgba {
  const raw = tokens[name];
  if (raw === undefined) throw new Error(`Token --${name} is not defined`);
  const alias = /^var\(\s*--([\w-]+)\s*\)$/.exec(raw);
  if (alias) {
    if (depth >= MAX_ALIAS_DEPTH) throw new Error(`Token --${name} aliases too deeply`);
    return resolveToken(tokens, alias[1], depth + 1);
  }
  try {
    return parseColor(raw);
  } catch (error) {
    throw new Error(`Token --${name}: ${(error as Error).message}`, { cause: error });
  }
}

/** Measures one pair in one theme. A translucent background is checked over each backdrop surface. */
export function evaluatePair(tokens: TokenMap, pair: ContrastPair, theme: Theme): PairResult[] {
  if (pair.themes && !pair.themes.includes(theme)) return [];
  const required = CONTRAST_THRESHOLD[pair.role];
  const stack = [pair.bg, ...(pair.layers ?? [])].map((name) => resolveToken(tokens, name));
  if (pair.bgAlpha !== undefined) stack[0] = { ...stack[0], a: stack[0].a * pair.bgAlpha };
  const surface = stack.reduce((below, above) => compositeOver(above, below));
  const foreground = resolveToken(tokens, pair.fg);
  const measure = (background: Rgba, backdrop?: string): PairResult => {
    const ratio = contrastRatio(foreground, background);
    return { pair, theme, backdrop, ratio, required, pass: ratio >= required };
  };
  if (surface.a >= 1) return [measure(surface)];
  return BACKDROP_TOKENS.map((backdrop) => measure(compositeOver(surface, resolveToken(tokens, backdrop)), backdrop));
}

/** One-line description of a failing result, naming the pair, theme and ratio. */
export function describeResult(result: PairResult): string {
  const tint = result.pair.bgAlpha === undefined ? "" : `/${Math.round(result.pair.bgAlpha * 100)}%`;
  const layers = result.pair.layers?.length ? ` + ${result.pair.layers.map((layer) => `--${layer}`).join(" + ")}` : "";
  const backdrop = result.backdrop ? ` over --${result.backdrop}` : "";
  return `--${result.pair.fg} on --${result.pair.bg}${tint}${layers}${backdrop} (${result.pair.role}, ${result.theme}): ${result.ratio.toFixed(2)}:1, needs ${result.required}:1`;
}
