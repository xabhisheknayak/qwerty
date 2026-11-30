# Qwerty — Relevant Skills & Multi-Agent Orchestration Guide

To build **Qwerty** fast and cleanly inside Google Antigravity without merge conflicts or wasted quota, organize your workflow around **5 specialized skills** and a **3-wave multi-agent execution plan**.

---

## 1. Relevant Skills to Configure / Reference

If you create reusable skill files in `.agent/skills/` (or include them as context instructions in Antigravity), these 5 skills cover 100% of Qwerty's technical surface:

### Skill 1: `chrome-mv3-crxjs`
* **Domain:** Chrome Extension Manifest V3 + Vite + `@crxjs/vite-plugin`.
* **Key Competencies:** Service worker lifecycle, typed `chrome.runtime.sendMessage` / `chrome.tabs.sendMessage`, `web_accessible_resources` for `notes.html`, `commands` API for `Alt+S` hotkey, and CSP-compliant local bundling.

### Skill 2: `youtube-dom-video-capture`
* **Domain:** YouTube SPA internals + HTML5 Media API.
* **Key Competencies:** Shadow DOM host mounting, re-parenting into `document.fullscreenElement` on `fullscreenchange`, `yt-navigate-finish` SPA route detection, `<video>` seeking + `readyState >= 3` decode verification, and `<canvas>` JPEG compression.

### Skill 3: `gemini-multimodal-json`
* **Domain:** Google Gemini API (`gemini-2.5-flash` / `gemini-4-hydrogen`).
* **Key Competencies:** Passing public YouTube URLs via `file_data.file_uri`, enforcing strict JSON output via `responseMimeType: "application/json"`, prompting for exact unobstructed slide timestamps, LaTeX math formatting, and graceful error/retry handling.

### Skill 4: `tiptap-katex-dexie`
* **Domain:** Local-first rich-text note editor.
* **Key Competencies:** TipTap React editor inside Shadow DOM, KaTeX math rendering (bundled locally), Markdown-to-HTML conversion, debounced autosave into Dexie.js IndexedDB, and clickable timestamp chips.

### Skill 5: `print-css-pdf-export`
* **Domain:** Web-to-PDF layout engineering.
* **Key Competencies:** `@media print` stylesheets, `break-inside: avoid` / `page-break-inside: avoid` on slide cards, hiding UI toolbars in print mode, crisp image scaling, and loading large `LectureRecord` blobs from IndexedDB inside an extension tab (`chrome-extension://.../notes.html?videoId=...`).

---

## 2. Multi-Agent Parallel Architecture

Running multiple agents works best when you **lock shared interfaces first**, then fan out to parallel agents with **strictly disjoint file ownership**, and finally run a single **Integrator Agent** to wire and test everything.

```text
[ Wave 0: Integrator Agent (high) ]
  Creates manifest.json, vite.config.ts, src/types/qwerty.ts, src/lib/db.ts
                    │
    ┌───────────────┼───────────────┬───────────────┐
    ▼               ▼               ▼               ▼
[ Agent A ]     [ Agent B ]     [ Agent C ]     [ Agent D ]
AI & Background YouTube Capture Sidebar UI      Popup & PDF
(xhigh)         (xhigh)         (high)          (high)
    │               │               │               │
    └───────────────┴───────────────┴───────────────┘
                    │
                    ▼
[ Wave 2: Integrator & QA Agent (xhigh) ]
  Wires components, fixes TS/build issues, verifies dist/
```

---

## 3. Agent Roles, Effort Levels & Quota Optimization

Use Gemini 4 Hydrogen **`high`** for standard UI/CRUD code and reserve **`xhigh`** for timing-sensitive, async, or integration-heavy tasks:

| Agent | Task Scope | Effort Level | Estimated Time |
| :--- | :--- | :--- | :--- |
| **Wave 0 — Architect** | Scaffold Vite + CRXJS, `manifest.json`, `src/types/qwerty.ts`, `src/lib/db.ts` | `high` | 15–20 min |
| **Wave 1A — AI Backend** | `src/lib/gemini.ts` + `src/background/index.ts` | `xhigh` | 20–30 min |
| **Wave 1B — Capture Engine** | `src/content/videoCapture.ts` + `src/content/index.tsx` | `xhigh` | 25–35 min |
| **Wave 1C — Sidebar Editor** | `src/sidebar/SidebarApp.tsx`, `SectionCard.tsx`, `EditorBlock.tsx` | `high` | 30–45 min |
| **Wave 1D — Popup & PDF** | `src/popup/*` + `src/notes/*` (`notes.html` & `notes.tsx`) | `high` | 20–30 min |
| **Wave 2 — Integrator** | Connect `content` <-> `sidebar` <-> `background`, run `tsc` & `vite build` | `xhigh` | 25–40 min |

*Because Wave 1A–1D run concurrently in Antigravity, total wall-clock build time drops from ~4 hours down to **~1.5 to 2 hours**.*

---

## 4. Rules to Avoid Multi-Agent Conflicts

1. **Never edit `src/types/qwerty.ts` during Wave 1.** If an agent thinks it needs a new field, instruct it to note it in its final summary so the Wave 2 Integrator adds it cleanly.
2. **Use Git commits between waves:** Commit after Wave 0 (`git commit -m "wave 0: foundation"`) and after Wave 1 (`git commit -m "wave 1: parallel modules"`). If Wave 2 breaks something, you can revert in 1 second.
3. **Pass `videoId` via URL query for PDF export:** Have the sidebar open `chrome.runtime.getURL("src/notes/notes.html?videoId=" + videoId)` so `notes.tsx` reads directly from IndexedDB (`Dexie.js`) instead of passing huge base64 images through `chrome.storage.local`.