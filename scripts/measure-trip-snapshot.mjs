import { spawnSync } from "node:child_process";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { validateTarget } from "./benchmark-template-reorder.mjs";

export const DELTA_SYNC_GZIP_LIMIT_BYTES = 204800;

export const TRIP_SHAPES = {
  typical: {
    days: 7,
    eventsPerDay: 5,
    packingItems: 40,
    reservations: 5,
    expenses: 20,
    documents: 10,
    dayNotes: 7,
    checklists: 3,
    checklistItemsPerChecklist: 5,
  },
  large: {
    days: 60,
    eventsPerDay: 20,
    packingItems: 300,
    reservations: 40,
    expenses: 400,
    documents: 150,
    dayNotes: 120,
    checklists: 60,
    checklistItemsPerChecklist: 10,
  },
};

export function percentile(values, rank) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  const index = Math.max(0, Math.ceil((rank / 100) * sorted.length) - 1);
  return sorted[index];
}

export function summarize(trip, counts, body, timesMs) {
  const buffer = Buffer.from(body);
  return {
    trip,
    counts,
    rawBytes: buffer.length,
    gzipBytes: gzipSync(buffer).length,
    brotliBytes: brotliCompressSync(buffer).length,
    p50Ms: percentile(timesMs, 50),
    p95Ms: percentile(timesMs, 95),
  };
}

export function decideDeltaSync(largeGzipBytes) {
  return largeGzipBytes <= DELTA_SYNC_GZIP_LIMIT_BYTES ? "no-delta-sync" : "propose-delta-sync";
}

export function validateBaseUrl(baseUrl) {
  if (!baseUrl) throw new Error("Set BENCHMARK_BASE_URL to a local production server");
  const url = new URL(baseUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    throw new Error("BENCHMARK_BASE_URL must be a local server");
}

export function main() {
  const connection = process.env.BENCHMARK_DATABASE_URL;
  validateTarget(connection, process.argv.includes("--confirm-disposable"));
  validateBaseUrl(process.env.BENCHMARK_BASE_URL);
  if (!process.env.BENCHMARK_USERNAME || !process.env.BENCHMARK_PASSWORD)
    throw new Error("Set BENCHMARK_USERNAME and BENCHMARK_PASSWORD");
  const result = spawnSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "scripts/measure-trip-snapshot.run.ts"],
    { stdio: "inherit", env: { ...process.env, DATABASE_URL: connection } }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
