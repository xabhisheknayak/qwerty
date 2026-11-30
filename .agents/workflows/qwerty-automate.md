---
description: Automate Qwerty parallel Wave 1 implementation and Wave 2 MV3 integration/verification
---

# /qwerty-automate

Automates Qwerty's multi-agent build pipeline using Antigravity `run_workflow` and the 5 domain skills in `.agents/skills/`.

## Steps

1. Read `AGENTS.md` and `openspec/changes/wave-1-core-modules/tasks.md` to confirm which tasks remain unchecked (`- [ ]`).
2. Execute `.agents/workflows/qwerty-parallel-build.py` via `run_workflow`:
   - **Phase 1 (`parallel`)**: Dispatches Track 1A, Track 1B, Track 1C, and Track 1D concurrently with strict disjoint file ownership.
   - **Phase 2 (Integrator & QA)**: Verifies cross-file prop and message contracts, runs `npx tsc --noEmit`, `npx vitest run`, and `npm run build`, audits `dist/manifest.json` and zero-CDN/zero-eval compliance, and updates `openspec/changes/wave-1-core-modules/tasks.md`.
3. Report build status, test results, and ready-to-load `dist/` verification to the user.
