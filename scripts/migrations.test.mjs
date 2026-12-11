import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const repoDir = join(import.meta.dirname, "..");
const migrationsDir = join(repoDir, "drizzle");
const journalPath = join(migrationsDir, "meta", "_journal.json");
const retiredTables = ["accounts", "sessions", "verification_tokens"];
const retiredSymbols = /\b(?:accounts|sessions|verificationTokens)\b/;
const retiredTable = '(?:"?public"?\\s*\\.\\s*)?"?(?:accounts|sessions|verification_tokens)\\b"?';
const tableListPrefix = '(?:(?:only\\s+)?["\\w.]+\\s*,\\s*)*';
const retiredSql = new RegExp(
  `\\b(?:from|join|into|references|update|copy|alter\\s+table|create\\s+table)\\s+(?:if\\s+(?:not\\s+)?exists\\s+)?(?:only\\s+)?${retiredTable}|\\b(?:drop\\s+table|truncate(?:\\s+table)?)\\s+(?:if\\s+exists\\s+)?${tableListPrefix}(?:only\\s+)?${retiredTable}`,
  "i"
);
const schemaModule = "[\"'][^\"']*\\bschema(?:\\.[cm]?[jt]sx?)?[\"']";
const retiredProperty =
  "(?:\\?\\.|\\.)\\s*(?:accounts|sessions|verificationTokens)\\b|(?:\\?\\.\\s*)?\\[\\s*[\"'](?:accounts|sessions|verificationTokens)[\"']\\s*\\]";

function usesRetiredTable(source) {
  if (retiredSql.test(source) || /\bpgTable\(\s*["'](?:accounts|sessions|verification_tokens)["']/.test(source)) {
    return true;
  }
  const namedBindings = source.matchAll(
    new RegExp(
      `\\b(?:import|export)\\s+(?:type\\s+)?(?:[\\w$]+\\s*,\\s*)?\\{([^}]+)\\}\\s*from\\s*${schemaModule}|\\{([^{}]+)\\}\\s*=\\s*(?:await\\s+)?(?:import|require)\\(\\s*${schemaModule}\\s*\\)`,
      "g"
    )
  );
  if ([...namedBindings].some(([, named, destructured]) => retiredSymbols.test(named ?? destructured))) return true;

  const namespaces = source.matchAll(
    new RegExp(
      `\\bimport\\s*\\*\\s*as\\s+([\\w$]+)\\s*from\\s*${schemaModule}|([\\w$]+)\\s*=\\s*(?:await\\s+)?(?:import|require)\\(\\s*${schemaModule}\\s*\\)`,
      "g"
    )
  );
  const owners = [
    String.raw`[\w$]+\s*(?:(?:\?\.|\.)\s*query\b|(?:\?\.\s*)?\[\s*["']query["']\s*\])`,
    "schema",
    ...[...namespaces].map(([, imported, assigned]) => (imported ?? assigned).replaceAll("$", "\\$")),
  ];
  return new RegExp(`(?<![\\w$])(?:${owners.join("|")})\\s*(?:${retiredProperty})`).test(source);
}

it.each([
  'SELECT * FROM ONLY "public"."sessions"',
  'COPY "accounts" TO STDOUT',
  'DROP TABLE IF EXISTS "public"."users", "public"."verification_tokens"',
  "TRUNCATE ONLY users, ONLY public.sessions",
  'import { sessions as legacy } from "@/db/schema.js"',
  'const { verificationTokens: legacy } = await import("@/db/schema")',
  'import * as tables from "@/db/schema"; tables["accounts"]',
  'database["query"]?.["sessions"]',
])("detects a retired table in %s", (source) => {
  expect(usesRetiredTable(source)).toBe(true);
});

it.each([
  'SELECT * FROM ONLY "user_sessions"',
  "COPY trusted_devices TO STDOUT",
  "DROP TABLE users, public.user_sessions",
  'import { userSessions } from "@/db/schema.js"',
  "database.query.userSessions",
  "profile.sessions",
])("keeps current tables and unrelated properties in %s", (source) => {
  expect(usesRetiredTable(source)).toBe(false);
});

function executableFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return executableFiles(path);
    return isExecutable(entry.name) ? [path] : [];
  });
}

function isExecutable(name) {
  return (name === "Dockerfile" || /\.(?:[cm]?[jt]sx?|sql|sh|ps1|ya?ml)$/.test(name)) && !/\.test\./.test(name);
}

it("has no runtime references to retired adapter tables", () => {
  const paths = [
    ...readdirSync(repoDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && isExecutable(entry.name))
      .map((entry) => join(repoDir, entry.name)),
    ...["src", "scripts", "tests", "docker", ".github/workflows", "site/scripts"].flatMap((dir) =>
      executableFiles(join(repoDir, dir))
    ),
  ];
  const references = paths.flatMap((path) => {
    const file = relative(repoDir, path).replaceAll("\\", "/");
    let source = readFileSync(path, "utf8");
    if (file === "tests/e2e/security-policy-fixture.spec.ts") {
      // This historical fixture exercises migration 0012 against the 0011 schema.
      source = source
        .replace("insert into sessions (session_token, user_id, expires)", "")
        .replace("select session_token from sessions where user_id", "");
    }
    return usesRetiredTable(source) ? [file] : [];
  });

  expect(references).toEqual([]);
});

describe("drizzle migrations", () => {
  it("has a committed journal", () => {
    expect(existsSync(journalPath)).toBe(true);
  });

  const { entries } = JSON.parse(readFileSync(journalPath, "utf8"));
  const sqlTags = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => name.replace(/\.sql$/, ""))
    .sort();

  it("lists every .sql file on disk, and nothing else", () => {
    expect(entries.map((entry) => entry.tag).sort()).toEqual(sqlTags);
  });

  it("numbers migrations sequentially from 0000", () => {
    entries.forEach((entry, index) => {
      expect(entry.idx).toBe(index);
      expect(entry.tag.startsWith(String(index).padStart(4, "0") + "_")).toBe(true);
    });
  });

  it("has at least the baseline migration", () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it("has a snapshot for every migration", () => {
    for (const entry of entries) {
      const prefix = entry.tag.slice(0, 4);
      expect(existsSync(join(migrationsDir, "meta", `${prefix}_snapshot.json`)), entry.tag).toBe(true);
    }
  });

  it("keeps journal timestamps strictly increasing", () => {
    const times = entries.map((entry) => entry.when);
    expect(times).toEqual([...times].sort((first, second) => first - second));
    expect(new Set(times).size).toBe(times.length);
  });

  it("drops only the retired adapter tables and preserves the Arrivo sessions schema", () => {
    const removal = entries[18];
    expect(removal, "migration after 0017").toBeDefined();
    const migration = readFileSync(join(migrationsDir, `${removal.tag}.sql`), "utf8");
    expect(migration.split("--> statement-breakpoint").map((statement) => statement.trim())).toEqual(
      retiredTables.map((table) => `DROP TABLE "${table}";`)
    );

    const before = JSON.parse(readFileSync(join(migrationsDir, "meta", "0017_snapshot.json"), "utf8"));
    const after = JSON.parse(readFileSync(join(migrationsDir, "meta", "0018_snapshot.json"), "utf8"));
    expect(after.tables["public.user_sessions"]).toEqual(before.tables["public.user_sessions"]);
    for (const table of retiredTables) {
      expect(after.tables[`public.${table}`]).toBeUndefined();
    }
  });
  describe("0004_instance_state_roles", () => {
    const migration = readFileSync(join(migrationsDir, "0004_instance_state_roles.sql"), "utf8");

    it("creates the singleton and seeds it, initialized only when an account already exists", () => {
      expect(migration).toContain('CREATE TABLE "instance_state"');
      expect(migration).toMatch(/INSERT INTO "instance_state"[\s\S]*CASE WHEN EXISTS \(SELECT 1 FROM "users"\)/);
    });

    it("promotes the sole legacy account", () => {
      expect(migration).toMatch(/UPDATE "users" SET "role" = 'admin' WHERE \(SELECT count\(\*\) FROM "users"\) = 1/);
    });

    it("halts with an operator remedy on several accounts, before any schema change", () => {
      const halt = migration.indexOf("RAISE EXCEPTION");
      expect(halt).toBeGreaterThan(-1);
      expect(migration).toContain("account_count > 1");
      expect(migration).toMatch(/delete the others/);
      expect(halt).toBeLessThan(migration.indexOf("CREATE TABLE"));
    });
  });
  describe("row version", () => {
    const versionedTables = [
      "trips",
      "days",
      "events",
      "reservations",
      "expenses",
      "documents",
      "trip_packing_lists",
      "packing_items",
      "itinerary_checklists",
      "checklist_items",
      "itinerary_notes",
      "notes",
    ];
    const column = entries.find((entry) => entry.tag.endsWith("_fat_phalanx"));
    const trigger = entries.find((entry) => entry.tag.endsWith("_row_version_trigger"));

    it("adds the version column to the twelve trip-content tables, defaulting existing rows to 1", () => {
      const migration = readFileSync(join(migrationsDir, `${column.tag}.sql`), "utf8");
      const added = [...migration.matchAll(/ALTER TABLE "(\w+)" ADD COLUMN "version" integer DEFAULT 1 NOT NULL/g)];
      expect(added.map((match) => match[1]).sort()).toEqual([...versionedTables].sort());
    });

    it("attaches the bump trigger to every one of those tables, after the column exists", () => {
      expect(entries.indexOf(trigger)).toBeGreaterThan(entries.indexOf(column));
      const migration = readFileSync(join(migrationsDir, `${trigger.tag}.sql`), "utf8");
      const attached = [
        ...migration.matchAll(
          /CREATE TRIGGER "\w+" BEFORE UPDATE ON "(\w+)" FOR EACH ROW EXECUTE FUNCTION "bump_row_version"\(\)/g
        ),
      ];
      expect(attached.map((match) => match[1]).sort()).toEqual([...versionedTables].sort());
    });

    it("ignores position, version and updated_at, and honours the keep-version switch", () => {
      const migration = readFileSync(join(migrationsDir, `${trigger.tag}.sql`), "utf8");
      expect(migration).toContain("to_jsonb(NEW) - 'position' - 'version' - 'updated_at'");
      expect(migration).toContain("to_jsonb(OLD) - 'position' - 'version' - 'updated_at'");
      expect(migration).toContain("current_setting('arrivo.keep_version', true) = 'on'");
      expect(migration).toContain("NEW.version = OLD.version + 1");
    });
  });
});
