import { describe, it, expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- source-scanning guard test reads repo files, not app storage
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { FontWeightScale, IconSize, TextSizeScale } from "./size-tokens";

/** Project 44px minimum target (WCAG 2.5.5 AAA / Apple HIG) the itinerary row actions are drawn inside (`size-11`). */
const ROW_ACTION_TARGET_PX = 44;

describe("IconSize", () => {
  it("uses whole positive pixel values so Lucide icons render crisply", () => {
    for (const [name, size] of Object.entries(IconSize)) {
      expect(Number.isInteger(size), name).toBe(true);
      expect(size, name).toBeGreaterThan(0);
    }
  });

  it("sizes the row drag and delete icons to read clearly inside their 44px targets", () => {
    expect(IconSize.rowAction).toBeGreaterThanOrEqual(16);
    expect(IconSize.rowAction).toBeLessThan(ROW_ACTION_TARGET_PX / 2);
  });

  it("keeps row action icons larger than the action-bar chip icons beneath the title", () => {
    expect(IconSize.rowAction).toBeGreaterThan(IconSize.actionChip);
  });
});

const SRC_DIR = join(process.cwd(), "src");

function tokenName(base: number): string {
  return `--fs-${String(base).replace(".", "-")}`;
}

async function listSourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return listSourceFiles(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    })
  );
  return nested.flat();
}

describe("TextSizeScale", () => {
  it("defines every scale value as a token that multiplies by --font-scale", async () => {
    const globalsCss = await readFile(join(SRC_DIR, "app", "globals.css"), "utf8");
    for (const base of TextSizeScale) {
      expect(globalsCss, String(base)).toContain(`${tokenName(base)}: calc(${base}px * var(--font-scale));`);
    }
  });

  it("is sorted and free of duplicates", () => {
    expect([...TextSizeScale]).toEqual([...new Set(TextSizeScale)].sort((first, second) => first - second));
  });

  it("aliases each semantic token to a numeric token", async () => {
    const globalsCss = await readFile(join(SRC_DIR, "app", "globals.css"), "utf8");
    const semantic = [...globalsCss.matchAll(/--fs-([a-z]+(?:-[a-z]+)*):\s*([^;]+);/g)];
    expect(semantic.length).toBeGreaterThanOrEqual(7);
    for (const [, , value] of semantic) {
      expect(value).toMatch(/^var\(--fs-\d+(-\d+)?\)$/);
    }
  });

  it("declares no numeric token that is missing from the scale list", async () => {
    const globalsCss = await readFile(join(SRC_DIR, "app", "globals.css"), "utf8");
    const declared = [...globalsCss.matchAll(/^\s*--fs-(\d+(?:-\d+)?):/gm)].map((match) => match[1]);
    expect(declared.sort()).toEqual(TextSizeScale.map((base) => tokenName(base).slice("--fs-".length)).sort());
  });

  it("only references --fs-* tokens that globals.css defines", async () => {
    const globalsCss = await readFile(join(SRC_DIR, "app", "globals.css"), "utf8");
    const defined = new Set([...globalsCss.matchAll(/^\s*--fs-([a-z0-9-]+):/gm)].map((match) => match[1]));
    const files = (await listSourceFiles(SRC_DIR)).filter((file) => !file.endsWith("size-tokens.test.ts"));
    const contents = await Promise.all(files.map((file) => readFile(file, "utf8")));
    const undefinedUses = files.flatMap((file, index) =>
      [...contents[index].matchAll(/var\(--fs-([a-z0-9-]+)\)/g)]
        .filter((match) => !defined.has(match[1]))
        .map((match) => `${relative(SRC_DIR, file)}: --fs-${match[1]}`)
    );
    expect(undefinedUses).toEqual([]);
  });

  it("leaves no inline font-scale calc in src outside arrivo-brand.tsx", async () => {
    const inline = /calc\(\s*(?:[0-9.]+px|var\(--fs-[a-z0-9-]+\))\s*\*\s*var\(--font-scale/;
    const files = (await listSourceFiles(SRC_DIR)).filter(
      (file) => !file.endsWith("size-tokens.test.ts") && !file.endsWith("arrivo-brand.tsx")
    );
    const contents = await Promise.all(files.map((file) => readFile(file, "utf8")));
    const offenders = files
      .filter((_file, index) => inline.test(contents[index]))
      .map((file) => relative(SRC_DIR, file));
    expect(offenders).toEqual([]);
  });
});

describe("FontWeightScale", () => {
  it("defines the weights in use as --fw-* tokens with matching numeric values", async () => {
    const globalsCss = await readFile(join(SRC_DIR, "app", "globals.css"), "utf8");
    const declared = Object.fromEntries(
      [...globalsCss.matchAll(/^\s*--fw-([a-z]+):\s*(\d+);/gm)].map((match) => [match[1], Number(match[2])])
    );
    expect(declared).toEqual(FontWeightScale);
  });

  it("only references --fw-* tokens that the scale defines", async () => {
    const files = (await listSourceFiles(SRC_DIR)).filter((file) => !file.endsWith("size-tokens.test.ts"));
    const contents = await Promise.all(files.map((file) => readFile(file, "utf8")));
    const undefinedUses = files.flatMap((file, index) =>
      [...contents[index].matchAll(/var\(--fw-([a-z0-9-]+)\)/g)]
        .filter((match) => !Object.hasOwn(FontWeightScale, match[1]))
        .map((match) => `${relative(SRC_DIR, file)}: --fw-${match[1]}`)
    );
    expect(undefinedUses).toEqual([]);
  });

  it("leaves no inline fontWeight literal in src", async () => {
    const literal = /fontWeight["']?\]?\s*[:=][^;},]*\b[1-9]00\b/;
    const files = (await listSourceFiles(SRC_DIR)).filter((file) => !file.endsWith("size-tokens.test.ts"));
    const contents = await Promise.all(files.map((file) => readFile(file, "utf8")));
    const offenders = files
      .filter((_file, index) => literal.test(contents[index]))
      .map((file) => relative(SRC_DIR, file));
    expect(offenders).toEqual([]);
  });
});
