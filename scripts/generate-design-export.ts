/**
 * Writes `design/tokens.json` from `src/app/globals.css` and Tailwind's palette.
 * Run `npm run design:export` after changing any design token, then commit the result.
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDesignExport, serializeDesignExport } from "../src/lib/design-export";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "design", "tokens.json");

const data = buildDesignExport({
  css: readFileSync(join(root, "src", "app", "globals.css"), "utf8"),
  tailwindTheme: readFileSync(require.resolve("tailwindcss/theme.css"), "utf8"),
});

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, serializeDesignExport(data));
console.log(`Wrote ${output}`);
