# No delta sync for the trip snapshot

Date: 2026-12-14. Status: accepted.

The mobile plan (`docs/plans/mobile-api.md`) says "Delta sync only if snapshot sizes justify it". This measures `GET /api/v1/trips/:tripId` to decide.

- **Rule.** No delta sync while the large trip's gzip body is at or under 200 KB (204,800 bytes). Over that, delta sync is proposed as new work.
- **Method.** `npm run measure:snapshot -- --confirm-disposable` seeds a typical and a very large generated trip into a local `arrivo_benchmark_*` database, signs in as an app client (`client: "app"`, bearer token), and reads each snapshot over HTTP from a production build (`next build` + `next start`) with `Accept-Encoding: identity`: 1 warm-up, 15 timed requests. It needs `BENCHMARK_DATABASE_URL`, `BENCHMARK_BASE_URL` (local), `BENCHMARK_USERNAME` and `BENCHMARK_PASSWORD`. Gzip uses `zlib.gzipSync` default level; brotli is shown for reference. Time is loopback: serialization, ETag hashing and response path, no network latency.
- **Shapes.** Typical: 7 days, 5 events a day (35), 40 packing items, 5 reservations, 20 expenses, 10 documents, 7 day notes, 3 checklists of 5 items. Large: 60 days, 20 events a day (1,200), 300 packing items, 40 reservations, 400 expenses, 150 documents, 120 day notes, 60 checklists of 10 items.
- **Numbers.**

  | Trip    | Raw         | Gzip      | Brotli   | p50      | p95      |
  | ------- | ----------- | --------- | -------- | -------- | -------- |
  | typical | 57,068 B    | 7,927 B   | 5,375 B  | 67.8 ms  | 150 ms   |
  | large   | 1,259,408 B | 133,003 B | 82,711 B | 178.6 ms | 202.2 ms |

  With 15 timed requests the p95 is the slowest one, so read it as a worst case, not a stable percentile.

- **Decision: `no-delta-sync`.** The large trip gzips to 133,003 B, 65% of the 204,800 B limit, and the typical trip to under 8 KB. Full snapshots plus the existing `ETag` revalidation stay. Revisit if the payload grows, for example new sections added to the snapshot, or if the large p50 time becomes a problem on phones.
- **Caveat.** Generated text repeats more than real trips, so real gzip ratios are likely worse. The large shape is far beyond a typical trip, which leaves room for that. The seed leaves out trip notes, event-level documents and other collaborators, so the large body is a slight underestimate; those rows are small next to 1,200 events and 400 expenses.
