// @vitest-environment node
import { expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { idempotencyKeys, packingTemplates, routeCache } from "./schema";

/** One entry of an index's `config.columns`: a column, or SQL for an expression index. */
type IndexConfigColumn = ReturnType<typeof getTableConfig>["indexes"][number]["config"]["columns"][number];

function columnName(column: IndexConfigColumn): string | undefined {
  return "name" in column ? column.name : undefined;
}

it("indexes idempotency_keys by created_at, so the retention sweep reads only expired rows", () => {
  const indexes = getTableConfig(idempotencyKeys).indexes.map((index) => ({
    name: index.config.name,
    columns: index.config.columns.map(columnName),
  }));
  expect(indexes).toContainEqual({ name: "idempotency_keys_created_at_idx", columns: ["created_at"] });
});

it("indexes route_cache by fetched_at, so the retention sweep reads only expired rows", () => {
  const indexes = getTableConfig(routeCache).indexes.map((index) => ({
    name: index.config.name,
    columns: index.config.columns.map(columnName),
  }));
  expect(indexes).toContainEqual({ name: "route_cache_fetched_at_idx", columns: ["fetched_at"] });
});

it("requires packing_templates.created_at, which replays compare against the stored row", () => {
  const column = getTableConfig(packingTemplates).columns.find((candidate) => candidate.name === "created_at");
  expect(column?.notNull).toBe(true);
});
