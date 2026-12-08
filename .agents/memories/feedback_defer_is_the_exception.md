---
name: defer-is-the-exception
description: Review and retrospective findings are fixed by default; defer only with a stated good reason
metadata:
  type: feedback
---

Plan a fix for a finding unless there is a good reason to defer (unlikely scenario, low chance of hitting it in production, and the like).

**Why:** the user said (2026-12-07) "I want deferring to be the exception, not the rule."

**How to apply:** in retrospectives, code reviews and deferred-work triage, default the disposition to fix, and write the reason next to every defer.
