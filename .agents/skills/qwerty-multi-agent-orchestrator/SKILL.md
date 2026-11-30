---
name: qwerty-multi-agent-orchestrator
description: >-
  Multi-agent parallel build orchestration for Qwerty (Wave 0 foundation, Wave 1
  disjoint tracks 1A/1B/1C/1D, Wave 2 integration & MV3 audit). Use when automating
  parallel coding agents or running the full Qwerty build-and-verify pipeline.
---

# Qwerty Multi-Agent Orchestrator

Automates Qwerty development using disjoint file ownership and gated wave verification, as defined in [AGENTS.md](../../../AGENTS.md) and [docs/parallel_agentic_coding_playbook.md](../../../docs/parallel_agentic_coding_playbook.md).

## Workflow Script

Run the automated parallel workflow via Antigravity's `run_workflow` tool using:
- Script: [qwerty-parallel-build.py](../../workflows/qwerty-parallel-build.py)
- Slash workflow guide: [qwerty-automate.md](../../workflows/qwerty-automate.md)

## Wave Architecture

1. **Wave 0 (Locked Contracts):** `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, `src/lib/db.ts`. Never modified during Wave 1.
2. **Wave 1 (4 Parallel Tracks):**
   - **Track 1A (`chrome-mv3-crxjs`, `gemini-multimodal-json`):** `src/lib/gemini.ts`, `src/background/index.ts`
   - **Track 1B (`youtube-dom-video-capture`):** `src/content/videoCapture.ts`, `src/content/index.tsx`
   - **Track 1C (`tiptap-katex-dexie`):** `src/index.css`, `src/sidebar/*`
   - **Track 1D (`print-css-pdf-export`):** `src/popup/*`, `src/notes/*`
3. **Wave 2 (Integrator & QA):**
   - Verify cross-module prop & message compatibility.
   - Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build`.
   - Audit `dist/manifest.json`, KaTeX local font assets, zero external CDNs, and zero `eval(`/`new Function(`.
