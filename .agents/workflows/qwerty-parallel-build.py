"""Automated parallel Wave 1 + Wave 2 integration workflow for Qwerty.

Run via Antigravity `run_workflow(ScriptPath=".agents/workflows/qwerty-parallel-build.py", ...)`.
Each Wave 1 agent owns a strictly disjoint set of files per `AGENTS.md`.
"""

import json


RESULT_SCHEMA = {
    "type": "object",
    "properties": {
        "track": {"type": "string"},
        "files_modified": {"type": "array", "items": {"type": "string"}},
        "notes": {"type": "string"},
    },
    "required": ["track", "files_modified", "notes"],
}

INTEGRATOR_SCHEMA = {
    "type": "object",
    "properties": {
        "tsc_passed": {"type": "boolean"},
        "tests_passed": {"type": "boolean"},
        "build_passed": {"type": "boolean"},
        "mv3_audit_passed": {"type": "boolean"},
        "fixes_applied": {"type": "array", "items": {"type": "string"}},
        "summary": {"type": "string"},
    },
    "required": [
        "tsc_passed",
        "tests_passed",
        "build_passed",
        "mv3_audit_passed",
        "fixes_applied",
        "summary",
    ],
}


TRACKS = [
    {
        "name": "Track 1A: MV3 Background Worker",
        "role": "Track 1A Background Agent",
        "prompt": """Read AGENTS.md, .agents/skills/chrome-mv3-crxjs/SKILL.md, src/types/qwerty.ts, src/lib/db.ts, src/lib/gemini.ts, and openspec/changes/wave-1-core-modules/specs/lecture-ai-analysis/spec.md.

You own ONLY `src/background/index.ts`. Do NOT modify any other file.

Implement `src/background/index.ts` completely:
1. Import `analyzeLectureVideo` from `../lib/gemini`, DB helpers (`deleteLecture`, `getLecture`, `listLectures`, `saveLecture`) from `../lib/db`, and `ChromeMessage`, `DEFAULT_MODEL`, `MessageResponse`, `QwertySettings` from `../types/qwerty`.
2. Read `QwertySettings` from `chrome.storage.local` (supporting both `{ qwertySettings: { apiKey, model } }` or top-level `{ apiKey, model }` keys cleanly, falling back to `DEFAULT_MODEL`).
3. Handle `chrome.runtime.onMessage.addListener((message: ChromeMessage, _sender, sendResponse) => { ... })`:
   - Synchronously `return true;` whenever handling any Qwerty `ChromeMessage` asynchronously.
   - Wrap async execution in `try/catch` and always reply with `MessageResponse<T>` (`{ ok: true, data }` or `{ ok: false, error }`).
   - Route:
     - `ANALYZE_VIDEO`: reads settings from `chrome.storage.local`, calls `analyzeLectureVideo(message.videoUrl, settings.apiKey, settings.model)`, and returns `{ ok: true, data }`.
     - `OPEN_PDF_EXPORT`: opens `chrome.runtime.getURL("src/notes/notes.html?videoId=" + encodeURIComponent(message.videoId))` in a new tab via `chrome.tabs.create` and returns `{ ok: true, data: null }`.
     - `GET_LECTURE`: calls `getLecture(message.videoId)` and returns `{ ok: true, data: lecture ?? null }`.
     - `SAVE_LECTURE`: calls `saveLecture(message.lecture)` and returns `{ ok: true, data: saved }`.
     - `DELETE_LECTURE`: calls `deleteLecture(message.videoId)` and returns `{ ok: true, data: null }`.
     - `LIST_LECTURES`: calls `listLectures()` and returns `{ ok: true, data: lectures }`.
4. Listen to `chrome.commands.onCommand` for `"manual-snap"`, query `{ active: true, currentWindow: true }`, and send `{ type: "MANUAL_SNAP" }` to the active tab via `chrome.tabs.sendMessage` (swallowing non-YouTube tab errors gracefully).
5. Export `handleRuntimeMessage` cleanly if helpful, and make sure TypeScript strict mode (`noUnusedLocals`, `noUnusedParameters`) is satisfied.

Verify `npx tsc --noEmit` on your background file or ensure zero TypeScript errors in `src/background/index.ts`, then call `finish`.""",
    },
    {
        "name": "Track 1B: Shadow DOM Content Mount",
        "role": "Track 1B Content Mount Agent",
        "prompt": """Read AGENTS.md, .agents/skills/youtube-dom-video-capture/SKILL.md, src/types/qwerty.ts, src/content/videoCapture.ts, and openspec/changes/wave-1-core-modules/specs/youtube-capture/spec.md.

You own ONLY `src/content/index.tsx` (keep `src/content/videoCapture.ts` untouched unless a strict export is missing; prefer reading it as-is). Do NOT modify `src/sidebar/*`, `src/background/*`, `src/popup/*`, `src/notes/*`, or `src/types/qwerty.ts`.

Implement `src/content/index.tsx` completely:
1. Import React (`StrictMode`), `createRoot` from `react-dom/client`, `createCaptureBridge`, `getVideoId` from `./videoCapture`, `SidebarApp` from `../sidebar/SidebarApp`, `sidebarCss` from `../index.css?inline`, and `katexCss` from `katex/dist/katex.min.css?inline`.
2. Rewrite any `url(...)` paths in `katexCss` (such as `fonts/KaTeX_*.woff2` or `/assets/KaTeX_*.woff2`) so relative font references resolve to `chrome.runtime.getURL("assets/<filename>")` (matching CRXJS output + `manifest.json` `web_accessible_resources`). Keep data URLs untouched.
3. Create (or reuse if already present) `#qwerty-shadow-host` fixed to the right edge (`position: fixed; top: 0; right: 0; z-index: 2147483647; pointer-events: none;`), attach an open ShadowRoot, inject `<style>` with `sidebarCss` and rewritten `katexCss`, and mount a `<div id="qwerty-root" style="pointer-events: auto;">` rendering `<SidebarApp capture={captureBridge} initialVideoId={getVideoId()} />`.
   - Note: Also dispatch a custom DOM event or expose an update hook (or let `SidebarApp` listen to `yt-navigate-finish` / `videoId` prop updates via a wrapper component in `src/content/index.tsx` that tracks `videoId` state on `yt-navigate-finish` and `popstate` and passes `videoId={videoId}` AND `capture={captureBridge}`!). Wait: check `SidebarApp` contract so both `{ capture }` and `{ capture, videoId }` work cleanly—make the wrapper pass `capture={captureBridge}` and `videoId={videoId}`.
4. Listen to `fullscreenchange` (and `webkitfullscreenchange`) and re-append `#qwerty-shadow-host` into `document.fullscreenElement || document.body` so Qwerty stays visible in YouTube fullscreen mode.
5. Listen to `yt-navigate-finish` and `popstate` to update mounted state and ensure `#qwerty-shadow-host` stays mounted on `document.body` / `document.fullscreenElement`.

Call `finish` with the modified file list and summary.""",
    },
    {
        "name": "Track 1C: Askify-Style Sidebar & TipTap Editor",
        "role": "Track 1C Sidebar UI Agent",
        "prompt": """Read AGENTS.md, .agents/skills/tiptap-katex-dexie/SKILL.md, src/types/qwerty.ts, src/lib/markdown.ts, src/lib/time.ts, and openspec/changes/wave-1-core-modules/specs/lecture-sidebar/spec.md.

You own ONLY `src/index.css`, `src/sidebar/EditorBlock.tsx`, `src/sidebar/SectionCard.tsx`, and `src/sidebar/SidebarApp.tsx`. Do NOT modify any other files.

Implement all 4 files cleanly:
1. `src/index.css`:
   - Keep `@tailwind base; @tailwind components; @tailwind utilities;`.
   - Add clean styles for `.qwerty-markdown` (headings, lists, inline code, `pre code` blocks, links, KaTeX display margins) so both Shadow DOM preview and `notes.html` look crisp.
   - Add `@media print` rules: `.no-print { display: none !important; }` and `.qwerty-print-section { break-inside: avoid; page-break-inside: avoid; }`.
2. `src/sidebar/EditorBlock.tsx`:
   - Props: `{ markdown: string; onChange: (nextMarkdown: string) => void }`.
   - Toggle tabs: **Preview** (default, renders `renderMarkdownWithKatex(markdown)` via `dangerouslySetInnerHTML`) and **Edit** (TipTap editor using `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-code-block-lowlight`, `lowlight` common languages, plus a Markdown/LaTeX source textarea toggle so raw `$...$` / `$$...$$` LaTeX and Markdown can always be edited directly without losing formulas). Keep it lightweight and fast inside Shadow DOM.
3. `src/sidebar/SectionCard.tsx`:
   - Props: `{ section: LectureSection; onSeek: (seconds: number) => void; onUpdate: (updated: LectureSection) => void; onDelete: (id: string) => void }`.
   - Displays clickable timestamp badge (`section.timestampLabel`) calling `onSeek(section.timestampSeconds)`.
   - Inline editable `section.topic` input.
   - Screenshot thumbnail (`section.screenshotDataUrl`) with click-to-expand lightbox modal inside the sidebar/shadow root.
   - `<EditorBlock markdown={section.notesMarkdown} onChange={...} />`.
   - Styled Q&A box displaying each `QuestionItem` (`question` and `solution` rendered with `renderMarkdownWithKatex`).
   - Delete section button.
4. `src/sidebar/SidebarApp.tsx`:
   - Export `interface SidebarAppProps { capture: CaptureBridge; videoId?: string | null; }` and `export function SidebarApp({ capture, videoId: externalVideoId }: SidebarAppProps)`.
   - Collapsible Askify-style UI: minimized floating pill button (`"Qwerty"`) on the right edge; expanded sleek dark-mode-friendly `400px`-wide panel (`h-[92vh]`, rounded, high-contrast slate/indigo styling).
   - Header actions: **Auto-Generate** (AI Notes), **Snap (Alt+S)**, **Export PDF**, **Minimize**.
   - Track active `videoId` from `externalVideoId ?? capture.getVideoId()`, plus listen to `yt-navigate-finish` and `popstate` so video switches reload via `chrome.runtime.sendMessage({ type: "GET_LECTURE", videoId })`.
   - Missing API key handling: if `ANALYZE_VIDEO` fails with `MISSING_API_KEY` (or missing key error), show a clear inline warning banner instructing the user to open the Qwerty toolbar popup and paste their Gemini API key (with dismiss button).
   - Auto-Generate flow: send `ANALYZE_VIDEO` to background -> show progress bar -> call `capture.captureAllSections(sections, onProgress)` -> save via `SAVE_LECTURE` -> render sections.
   - Manual Snap flow (`Snap` button or `MANUAL_SNAP` runtime message): call `capture.captureCurrentFrame()`, create a new `LectureSection` (`isManualSnap: true`), insert in chronological order, and autosave via `SAVE_LECTURE`.
   - Listen to `chrome.runtime.onMessage` for `MANUAL_SNAP` and `TOGGLE_SIDEBAR` (supporting `open?: boolean` or toggling when omitted).
   - Debounced autosave (`500ms`) via `SAVE_LECTURE` whenever lecture title, summary, or sections change.
   - Export PDF button sends `SAVE_LECTURE` (if pending) then `OPEN_PDF_EXPORT` with `videoId`.

Call `finish` with the modified file list and notes.""",
    },
    {
        "name": "Track 1D: Toolbar Popup & Printable Notes Exporter",
        "role": "Track 1D Popup and PDF Agent",
        "prompt": """Read AGENTS.md, .agents/skills/print-css-pdf-export/SKILL.md, src/types/qwerty.ts, src/lib/db.ts, src/lib/markdown.ts, openspec/changes/wave-1-core-modules/specs/popup-settings/spec.md, and openspec/changes/wave-1-core-modules/specs/notes-export/spec.md.

You own ONLY `src/popup/popup.html`, `src/popup/popup.tsx`, `src/notes/notes.html`, and `src/notes/notes.tsx`. Do NOT modify any other files.

Implement all 4 files completely:
1. `src/popup/popup.html` & `src/popup/popup.tsx`:
   - `320px`-wide clean popup titled **Qwerty Settings** (import `../index.css`).
   - Password/masked input for Gemini API Key + show/hide toggle, plus model selector populated from `QWERTY_MODEL_OPTIONS` plus a "Custom model..." option allowing custom model string entry, saved to `chrome.storage.local` (store `{ qwertySettings: { apiKey, model }, apiKey, model }` so both nested and flat lookups work seamlessly) with "Saved!" confirmation state.
   - **Toggle Sidebar on Current Video** button: queries `{ active: true, currentWindow: true }`, sends `{ type: "TOGGLE_SIDEBAR" }` via `chrome.tabs.sendMessage`, and shows helpful status if not on a YouTube watch page or if the content script needs a tab refresh.
   - Saved lectures section loading via `listLectures()` from `../lib/db`: displays lecture title, timestamp/section count, **Open PDF** button (opens `chrome.runtime.getURL("src/notes/notes.html?videoId=" + encodeURIComponent(lecture.videoId))` in a new tab), and **Delete** button (`deleteLecture(lecture.videoId)` + refreshes list).
2. `src/notes/notes.html` & `src/notes/notes.tsx`:
   - Import `../index.css` and `katex/dist/katex.min.css` locally (zero external CDN links).
   - Read `videoId` from `new URLSearchParams(window.location.search).get("videoId")`.
   - Load `LectureRecord` directly via `getLecture(videoId)` from `../lib/db`. Handle loading, missing `videoId`, and lecture-not-found states gracefully.
   - Sticky top toolbar with `no-print print:hidden` classes containing:
     - **Save as PDF** button calling `window.print()`.
     - **Download Markdown (.md)** button generating a `.md` download via `lectureToMarkdown(lecture)` from `../lib/markdown`.
   - Clean academic study-guide body:
     - Lecture Title, clickable YouTube source URL, updated timestamp, and Executive Summary card.
     - Ordered section cards each wrapped in `.qwerty-print-section` (`break-inside: avoid; page-break-inside: avoid;` via CSS & inline style safeguard) displaying timestamp badge, section topic, full-width screenshot `<img>` (if present), `renderMarkdownWithKatex(section.notesMarkdown)`, and a highlighted Questions & Solutions box rendering each question/solution with `renderMarkdownWithKatex`.

Call `finish` with the modified file list and notes.""",
    },
]


async def main():
    phase("Wave 1: Parallel Module Implementation (Tracks 1A-1D)")
    results = await parallel(
        TRACKS,
        lambda t: agent(
            t["prompt"],
            schema=RESULT_SCHEMA,
            role=t["role"],
            workspace="inherit",
        ),
    )
    for res in results:
        log(f"[{res['track']}] Modified: {', '.join(res['files_modified'])} — {res['notes']}")

    phase("Wave 2: Integration, Build Verification & MV3 Audit")
    integration = await agent(
        f"""Read AGENTS.md and openspec/changes/wave-1-core-modules/tasks.md.
All 4 Wave 1 parallel tracks have finished:
{json.dumps(results, indent=2)}

Perform complete Wave 2 Integration & Verification:
1. Check cross-module interfaces between `src/content/index.tsx` <-> `src/sidebar/SidebarApp.tsx` <-> `src/background/index.ts` <-> `src/popup/popup.tsx` <-> `src/notes/notes.tsx` against `src/types/qwerty.ts`.
2. Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build`. Fix any TypeScript, Vite, CRXJS, CSS, or test issues until ALL THREE pass with exit code 0.
3. Verify `dist/manifest.json` exists and every referenced asset path resolves to a real file in `dist/`, including bundled KaTeX font files (`.woff2`/`.woff`/`.ttf`) in `dist/assets/`.
4. Audit `src/` and `dist/` to confirm ZERO external CDN `<script>`/`<link>` tags and ZERO `eval(` or `new Function(` calls in Qwerty's source or built HTML/JS.
5. Update `openspec/changes/wave-1-core-modules/tasks.md` marking all completed tasks `[x]`.

Call `finish` with exact verification results.""",
        schema=INTEGRATOR_SCHEMA,
        role="Wave 2 Integrator & QA",
        workspace="inherit",
    )
    log("Integration result:", json.dumps(integration, indent=2))
    return integration


await main()
