// @vitest-environment node
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Runs the repo's ESLint config against virtual files, so loosening the rule or its allowlist turns the build red.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST = [
  "src/app/(auth)/actions.ts",
  "src/app/account-setup/actions.ts",
  "src/app/account-reset/actions.ts",
  "src/app/account-recovery/actions.ts",
];
const FILE_LEVEL = '"use server";\n\nexport async function save() {}\n';
const INLINE = 'export function build() {\n  return async function save() {\n    "use server";\n  };\n}\n';

const eslint = new ESLint({ cwd: ROOT });

async function directiveErrors(source, filePath) {
  const [result] = await eslint.lintText(source, { filePath: join(ROOT, filePath) });
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  return result.messages.filter((message) => message.ruleId === "no-restricted-syntax");
}

describe('the "use server" lint rule', { timeout: 60_000 }, () => {
  it.each([
    ["a file-level directive", "src/app/(app)/trips/actions.ts", FILE_LEVEL],
    ["a file-level directive in single quotes", "src/lib/save.ts", "'use server';\n"],
    ["a file-level directive in a JavaScript file", "src/lib/save.js", FILE_LEVEL],
    ["a file-level directive in a .mts file", "src/lib/save.mts", FILE_LEVEL],
    ["a file-level directive in a .cts file", "src/lib/save.cts", FILE_LEVEL],
    ["a file-level directive in a .cjs file", "src/lib/save.cjs", FILE_LEVEL],
    ["a file beside an allowlisted one", "src/app/account-setup/more-actions.ts", FILE_LEVEL],
    ["an inline directive", "src/app/(app)/trips/page.tsx", INLINE],
  ])("rejects %s, naming the allowlist", async (_label, filePath, source) => {
    const errors = await directiveErrors(source, filePath);
    expect(errors).toHaveLength(1);
    expect(errors[0].severity).toBe(2);
    for (const allowed of ALLOWLIST) expect(errors[0].message).toContain(allowed);
  });

  it.each(ALLOWLIST)("allows both forms in %s", async (filePath) => {
    expect(await directiveErrors(FILE_LEVEL, filePath)).toEqual([]);
    expect(await directiveErrors(INLINE, filePath)).toEqual([]);
  });

  it.each([
    ["a comment", '// "use server"\nexport const answer = 42;\n'],
    ["an ordinary expression", 'export const directive = "use server";\n'],
    ["a string statement after other code", 'export const answer = 42;\n"use server";\n'],
  ])("ignores the string in %s", async (_label, source) => {
    expect(await directiveErrors(source, "src/lib/save.ts")).toEqual([]);
  });
});
