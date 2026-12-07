// @vitest-environment node
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Runs the repo's ESLint config against virtual files, so loosening the restriction or its allowlist turns the build red.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST = [
  "tests/e2e/server-action.test.ts",
  "tests/e2e/steps/account-setup.steps.ts",
  "tests/e2e/steps/app-bootstrap.steps.ts",
  "tests/e2e/steps/auth.steps.ts",
  "tests/e2e/steps/integrated-onboarding.steps.ts",
  "tests/e2e/steps/password-reset.steps.ts",
];
const importFrom = (specifier) =>
  `import { waitForServerActionResponse } from "${specifier}";\n\nexport const wait = waitForServerActionResponse;\n`;

const eslint = new ESLint({ cwd: ROOT });

async function importErrors(source, filePath) {
  const [result] = await eslint.lintText(source, { filePath: join(ROOT, filePath) });
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  return result.messages.filter((message) => message.ruleId === "no-restricted-imports");
}

describe("the server-action wait import restriction", { timeout: 60_000 }, () => {
  it.each([
    ["a non-auth step file", "tests/e2e/steps/app-activity.steps.ts", importFrom("../server-action")],
    ["an E2E helper", "tests/e2e/api-support.ts", importFrom("./server-action")],
    ["an import with an extension", "tests/e2e/steps/trips.steps.ts", importFrom("../server-action.ts")],
    ["an import with a .js extension", "tests/e2e/steps/trips.steps.ts", importFrom("../server-action.js")],
    ["a re-export", "tests/e2e/api-support.ts", 'export * from "./server-action";\n'],
  ])("rejects %s", async (_label, filePath, source) => {
    const errors = await importErrors(source, filePath);
    expect(errors).toHaveLength(1);
    expect(errors[0].severity).toBe(2);
    expect(errors[0].message).toContain("waitForApiResponse");
  });

  it.each(ALLOWLIST)("allows %s", async (filePath) => {
    const specifier = filePath.includes("/steps/") ? "../server-action" : "./server-action";
    expect(await importErrors(importFrom(specifier), filePath)).toEqual([]);
  });

  it("leaves a module with a similar name alone", async () => {
    expect(await importErrors(importFrom("../server-action-ts"), "tests/e2e/steps/trips.steps.ts")).toEqual([]);
  });

  it("keeps the storage backend restriction in E2E files", async () => {
    const source = 'import { put } from "@vercel/blob";\n\nexport const upload = put;\n';
    expect(await importErrors(source, "tests/e2e/steps/trips.steps.ts")).toHaveLength(1);
  });
});
