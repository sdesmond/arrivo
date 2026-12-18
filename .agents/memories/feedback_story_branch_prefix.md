---
name: story-branch-prefix
description: Story branches are named story/<slug>, cut from the epic's feature branch
metadata:
  type: feedback
---

Story branches always start with `story/` and are cut from the epic's feature branch (user, 2026-12-17).

**Why:** user's naming convention.

**How to apply:** when building a ticket from the tree, create `story/<slug>` off the feature branch and PR back into it.
