// @vitest-environment node
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Run the repo's ESLint config against virtual files, including former auth exceptions.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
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
    ["the former recovery action", "src/app/account-recovery/actions.ts", FILE_LEVEL],
    ["the former reset action", "src/app/account-reset/actions.ts", FILE_LEVEL],
    ["the former sign-in action", "src/app/sign-in/actions.ts", FILE_LEVEL],
    ["the former sign-up action", "src/app/sign-up/actions.ts", FILE_LEVEL],
    ["the former setup action", "src/app/setup/actions.ts", FILE_LEVEL],
    ["the former account setup action", "src/app/account-setup/actions.ts", FILE_LEVEL],
    ["an inline directive", "src/app/(app)/trips/page.tsx", INLINE],
  ])("rejects %s", async (_label, filePath, source) => {
    const errors = await directiveErrors(source, filePath);
    expect(errors).toHaveLength(1);
    expect(errors[0].severity).toBe(2);
    expect(errors[0].message).toContain("/api/v1");
  });

  it.each([
    ["a comment", '// "use server"\nexport const answer = 42;\n'],
    ["an ordinary expression", 'export const directive = "use server";\n'],
    ["a string statement after other code", 'export const answer = 42;\n"use server";\n'],
  ])("ignores the string in %s", async (_label, source) => {
    expect(await directiveErrors(source, "src/lib/save.ts")).toEqual([]);
  });
});
