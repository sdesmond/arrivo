# Architecture decision records

Each `adr-*.md` file records one decision that is hard to reverse, why it was made, and what it costs.

Many "Source:" lines name epic, story or plan files (`epic-*.md`, `story-*-plan.md`, `plan-*.md`, `deferred-work.md`). Those planning files were removed when the `/api/v1` work merged into `main`. They are still in git history at commit `a3aec822`:

```sh
git show a3aec822:_bmad-output/initiative-mobile-api/<epic-folder>/<file>.md
git ls-tree -r --name-only a3aec822 -- _bmad-output/initiative-mobile-api
```

The commit hashes cited in the ADRs remain valid on `main`.
