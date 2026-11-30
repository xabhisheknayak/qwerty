# Proposal

## Why

With `wave-0-foundation` providing the Manifest V3 build shell, frozen TypeScript contracts (`src/types/qwerty.ts`), and extension-origin Dexie database (`src/lib/db.ts`), Qwerty currently has only placeholder entrypoints and cannot analyze lectures, capture YouTube frames, edit notes in-page, or export study guides. Implementing Wave 1's four core tracks—plus essential edge-case hardening (missing API key prompt, `seeked` timeout fallback, and Shadow DOM KaTeX styling)—delivers the full end-to-end extension workflow ready to load unpacked in Chrome.

## What Changes

- Implement the Gemini multimodal lecture analyzer (`src/lib/gemini.ts`) and MV3 service worker message router (`src/background/index.ts`) supporting `ANALYZE_VIDEO`, `OPEN_PDF_EXPORT`, `manual-snap` (`Alt+S`) tab forwarding, and extension-origin `QwertyDB` CRUD (`GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`).
- Implement YouTube player capture (`src/content/videoCapture.ts`) and Shadow DOM content injection (`src/content/index.tsx`) with safe mute/pause/seek/restore JPEG capture (including a 5-second `seeked` timeout fallback), `fullscreenchange` re-parenting, and `yt-navigate-finish` SPA tracking.
- Implement the Askify-style Shadow DOM sidebar (`src/sidebar/SidebarApp.tsx`, `src/sidebar/SectionCard.tsx`, `src/sidebar/EditorBlock.tsx`, `src/index.css`) with minimized pill / `400px` panel toggle, AI auto-generation with inline missing-API-key guidance, `Alt+S` manual snap, debounced autosave, clickable timestamps, TipTap + KaTeX editing, and Q&A walkthrough cards.
- Implement the `320px` toolbar popup (`src/popup/popup.html`, `src/popup/popup.tsx`) for Gemini API key & model settings, active-tab sidebar toggling, and saved-lecture management (`listLectures`, open PDF, delete).
- Implement the printable study-guide exporter (`src/notes/notes.html`, `src/notes/notes.tsx`) reading from `QwertyDB` by `videoId`, rendering Markdown + locally bundled KaTeX math + section screenshots + Q&A boxes, supporting `@media print` PDF export (`break-inside: avoid`) and `.md` download.

## Capabilities

### New Capabilities
- `lecture-ai-analysis`: Gemini REST API multimodal YouTube lecture analysis and MV3 background service worker orchestration for analysis, hotkeys, PDF tab launch, and lecture storage RPC.
- `youtube-capture`: YouTube `<video>` seeking, safe canvas JPEG frame capture with timeout resilience, and Shadow DOM sidebar mounting across fullscreen and SPA route changes.
- `lecture-sidebar`: Collapsible in-page lecture notebook panel with AI generation progress, manual snap insertion, clickable timestamps, Q&A display, debounced persistence, and TipTap/KaTeX rich editing.
- `popup-settings`: Extension toolbar popup for managing Gemini BYOK credentials, selecting models, reopening/toggling the YouTube sidebar, and managing saved lectures.
- `notes-export`: Dedicated extension study-guide viewer supporting locally rendered math, print-safe Chrome PDF export, and Markdown file download.

### Modified Capabilities
<!-- None: wave-0-foundation has not been archived into openspec/specs/ yet, and none of the Wave 0 contracts need breaking changes. -->

## Impact

- **Implemented Wave 1 Files:** `src/lib/gemini.ts`, `src/background/index.ts`, `src/content/videoCapture.ts`, `src/content/index.tsx`, `src/index.css`, `src/sidebar/SidebarApp.tsx`, `src/sidebar/SectionCard.tsx`, `src/sidebar/EditorBlock.tsx`, `src/popup/popup.html`, `src/popup/popup.tsx`, `src/notes/notes.html`, `src/notes/notes.tsx`.
- **Untouched Wave 0 Contracts:** `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, and `src/lib/db.ts` remain locked and unmodified unless an integration fix requires an additive update.
- **Test Coverage:** Unit tests for Gemini JSON parsing/error mapping, YouTube time formatting / capture helpers, and Markdown export formatting alongside full `tsc --noEmit`, `vitest run`, `vite build`, and MV3 bundle verification.
