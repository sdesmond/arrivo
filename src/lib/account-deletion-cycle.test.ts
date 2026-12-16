// @vitest-environment node
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SOURCE_ROOT = resolve(process.cwd(), "src");
const ENTRY_MODULES = ["account-deletion", "account-deletion-admin", "account-deletion-core"];

/** The source file a specifier names, or undefined for a package. */
function resolveImport(importer: string, specifier: string): string | undefined {
  if (!specifier.startsWith("@/") && !specifier.startsWith(".")) return undefined;
  const base = specifier.startsWith("@/")
    ? join(SOURCE_ROOT, specifier.slice(2))
    : resolve(dirname(importer), specifier);
  const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((candidate) =>
    ts.sys.fileExists(candidate)
  );
  if (!found) throw new Error(`Cannot resolve ${specifier} from ${importer}`);
  return found;
}

/** What the module loads at run time: transpiling first drops type-only imports. */
function runtimeImports(file: string): string[] {
  const source = ts.sys.readFile(file);
  if (source === undefined) throw new Error(`Cannot read ${file}`);
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve },
  });
  return ts.preProcessFile(outputText, true, true).importedFiles.flatMap(({ fileName }) => {
    const target = resolveImport(file, fileName);
    return target ? [target] : [];
  });
}

function findCycles(entries: string[]): string[] {
  const finished = new Set<string>();
  const path: string[] = [];
  const cycles: string[] = [];
  const name = (file: string) => relative(SOURCE_ROOT, file).replaceAll("\\", "/");

  function visit(file: string): void {
    const start = path.indexOf(file);
    if (start >= 0) {
      cycles.push([...path.slice(start), file].map(name).join(" -> "));
      return;
    }
    if (finished.has(file)) return;
    path.push(file);
    runtimeImports(file).forEach(visit);
    path.pop();
    finished.add(file);
  }

  entries.forEach(visit);
  return cycles;
}

describe("account deletion imports", () => {
  it("has no runtime import cycle reachable from the deletion modules", () => {
    expect(findCycles(ENTRY_MODULES.map((module) => join(SOURCE_ROOT, "lib", `${module}.ts`)))).toEqual([]);
  });
});
