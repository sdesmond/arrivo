// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Every export of a "use server" file is a callable endpoint, and lint allows any function in the four auth files. This
// pins the eight actions that are the auth boundary, so a ninth turns the build red. Temporary until phase 6a.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const AUTH_ACTIONS = {
  "src/app/(auth)/actions.ts": ["setupAdminAction", "signInAction", "signOutAction", "verifyMfaAction"],
  "src/app/account-recovery/actions.ts": ["completeAdminRecoveryAction"],
  "src/app/account-reset/actions.ts": ["completePasswordResetAction"],
  "src/app/account-setup/actions.ts": ["completeAccountSetupAction", "signOutAndContinueSetupAction"],
};

/** The names a module exports at runtime; types are erased, so they are left out. */
function runtimeExports(source) {
  const { statements } = ts.createSourceFile("actions.ts", source, ts.ScriptTarget.Latest, true);
  return statements
    .flatMap((statement) => {
      if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) return [];
      if (ts.isExportAssignment(statement)) return ["default"];
      if (ts.isExportDeclaration(statement)) {
        if (statement.isTypeOnly) return [];
        const clause = statement.exportClause;
        if (!clause) return [`* from ${statement.moduleSpecifier.getText()}`];
        if (ts.isNamespaceExport(clause)) return [clause.name.text];
        return clause.elements.filter((element) => !element.isTypeOnly).map((element) => element.name.text);
      }
      const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
      if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
      if (modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) return ["default"];
      if (ts.isVariableStatement(statement)) {
        return statement.declarationList.declarations.map((declaration) => declaration.name.getText());
      }
      return [statement.name.getText()];
    })
    .sort();
}

describe("the auth server-action boundary", () => {
  it.each(Object.entries(AUTH_ACTIONS))("%s exports only its auth actions", (path, expected) => {
    const exported = runtimeExports(readFileSync(join(ROOT, path), "utf8"));
    expect(exported, `${path} must export exactly: ${expected.join(", ")}. Add an /api/v1 route instead.`).toEqual(
      expected
    );
  });

  it("sees every form of runtime export and ignores types", () => {
    const source = [
      "export interface State {}",
      "export type Result = string;",
      'export type { Other } from "./other";',
      "export async function declared() {}",
      "export const assigned = async () => {};",
      "async function local() {}",
      "export { local as renamed };",
      "export default local;",
      'export * from "./more";',
    ].join("\n");
    expect(runtimeExports(source)).toEqual(['* from "./more"', "assigned", "declared", "default", "renamed"]);
  });
});
