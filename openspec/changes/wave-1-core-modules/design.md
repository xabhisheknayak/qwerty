# Design

## Context

See `proposal.md` for motivation and scope. Wave 0 established `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, and `src/lib/db.ts`. Wave 1 implements the four core product tracks (`1A` AI & Background, `1B` YouTube Capture & Shadow DOM, `1C` Sidebar & Rich Editor, `1D` Popup & Print PDF) plus Wave 2/3 integration and resilience features against those frozen contracts.

## Goals / Non-Goals

**Goals:**
- Implement complete end-to-end functionality across `src/lib/gemini.ts`, `src/background/index.ts`, `src/content/*`, `src/sidebar/*`, `src/popup/*`, and `src/notes/*`.
- Share pure formatting/rendering helpers (`formatTimestamp`, math-aware Markdown+KaTeX rendering, Markdown export serialization) so sidebar preview and printable notes render consistently and can be unit-tested in Vitest.
- Preserve strict MV3 compliance (local bundled KaTeX CSS/fonts, zero external CDNs, zero `eval`/`new Function`, synchronous `return true` for async Chrome listeners).

**Non-Goals:**
- Cloud sync, backend proxy servers, or modifying Wave 0's `manifest.json` permissions scope.

## Decisions

### 1. Shared Pure Helpers for Timestamp Formatting & Math/Markdown Rendering
- **Decision:** Extract pure helpers into `src/lib/markdown.ts` (math-delimited `marked` + `katex` rendering and `lectureToMarkdown` serialization) and export `formatTimestamp` from `src/content/videoCapture.ts`.
- **Rationale:** Both `EditorBlock.tsx` (sidebar preview) and `notes.tsx` (PDF study guide) need identical `$...$` / `$$...$$` LaTeX + Markdown rendering without duplicating KaTeX delimiter regexes or calling `eval`. Pure helpers are also directly testable in `vitest`.
- **Alternative Considered:** Duplicating `marked` + `katex` parsing inside both `EditorBlock.tsx` and `notes.tsx`. Rejected to avoid drift and duplication.

### 2. Shadow DOM KaTeX Font URL Resolution
- **Decision:** Import `src/index.css?inline` and `katex/dist/katex.min.css?inline` in `src/content/index.tsx`, rewriting relative/root font `url(...)` paths in the injected stylesheet to `chrome.runtime.getURL(...)` before appending `<style>` inside the Shadow DOM root.
- **Rationale:** Inside a content-script Shadow DOM on `https://www.youtube.com`, root-relative `/assets/KaTeX_*.woff2` URLs would otherwise resolve against `youtube.com` instead of `chrome-extension://<id>/assets/...` (already exposed via `web_accessible_resources` in `manifest.json`). Meanwhile `notes.html` runs directly on `chrome-extension://` and imports `katex/dist/katex.min.css` normally.
- **Alternative Considered:** Omitting KaTeX CSS from the Shadow DOM sidebar. Rejected because equations in sidebar previews would render unstyled.

### 3. TipTap + KaTeX Dual Edit/Preview Flow in `EditorBlock.tsx`
- **Decision:** Provide an inline toggle between **Preview** (formatted Markdown + rendered KaTeX equations) and **Edit** (TipTap `StarterKit` + `CodeBlockLowlight` + Markdown source sync / quick-edit) inside `EditorBlock.tsx`.
- **Rationale:** TipTap inside Shadow DOM handles rich text and code blocks cleanly while preserving canonical `notesMarkdown` (`$...$` / `$$...$$`) strings for IndexedDB persistence, `notes.html` print rendering, and `.md` export.

### 4. Resilient Gemini JSON Parsing & Missing-Key Inline UX
- **Decision:** In `src/lib/gemini.ts`, strip optional markdown code fences before `JSON.parse`, validate required fields, generate stable fallback section IDs, and map HTTP 400/401/403/404/429 and empty/blocked responses to clear error messages (distinguishing missing API key with a clear message/code). In `SidebarApp.tsx`, detect missing API key errors (or check before/during `ANALYZE_VIDEO`) and show an inline prompt guiding the user to the Qwerty toolbar popup.
- **Rationale:** Prevents cryptic JSON syntax errors or silent hangs when users click Auto-Generate before configuring a key or when Gemini wraps JSON in ````json` fences.

### 5. `seeked` 5-Second Timeout Fallback in `captureAllSections`
- **Decision:** Wrap each seek wait in `Promise.race` with a 5-second timeout fallback before checking `readyState >= 3` (short-polling with a cap) and a `350ms` settle delay, wrapped in `try/finally` to guarantee restoration of `currentTime`, `muted`, and `paused`.
- **Rationale:** YouTube can occasionally stall or suppress `seeked` during buffering/ad-state transitions; a bounded timeout prevents batch capture from hanging indefinitely while still restoring the user's player state.

### 6. `notes.html` Print Styling & Markdown Export
- **Decision:** Place `@media print` rules in `src/index.css` / `src/notes/notes.tsx` styles hiding `.no-print` toolbars (`display: none !important`) and applying `break-inside: avoid; page-break-inside: avoid;` on `.qwerty-print-section` cards, plus a `Download Markdown (.md)` action generating a `Blob` object URL.

## Risks / Trade-offs

- **[Gemini `file_uri` fails on private/age-restricted YouTube videos]** -> Surface a clear error message in `gemini.ts` and allow users to continue taking manual `Alt+S` snaps + notes locally.
- **[YouTube DOM selectors change over time]** -> Query `video.html5-main-video` with fallback to `document.querySelector("video")` and guard against `videoWidth === 0`.
- **[HTML injection from AI Markdown output]** -> Escape raw HTML or disable raw HTML in `marked` / sanitize math placeholders before `marked` runs so rendered notes remain safe.
