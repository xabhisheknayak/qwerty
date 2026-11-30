# Tasks

## 1. Shared Formatting, Gemini Analyzer & Background Worker (Track 1A)

- [x] 1.1 Create `src/lib/markdown.ts` (`renderMarkdownWithKatex` with HTML-safe Markdown and inline/block KaTeX rendering, plus `lectureToMarkdown`) and `src/lib/markdown.test.ts` verifying math delimiters, HTML escaping, and `.md` export formatting via `npx vitest run`.
- [x] 1.2 Implement `src/lib/gemini.ts` (`analyzeLectureVideo`, structured JSON prompt, fence stripping, chronological section normalization, and HTTP/API error mapping) and `src/lib/gemini.test.ts` verifying response parsing and error messages via `npx vitest run`.
- [x] 1.3 Implement `src/background/index.ts` routing `ANALYZE_VIDEO`, `OPEN_PDF_EXPORT`, `GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`, and `chrome.commands.onCommand` (`manual-snap` -> `MANUAL_SNAP`) with synchronous `return true;` and `MessageResponse<T>` envelopes; verify via `npx tsc --noEmit`.

## 2. YouTube Capture Engine & Shadow DOM Mount (Track 1B)

- [x] 2.1 Implement `src/content/videoCapture.ts` (`getVideoId`, `formatTimestamp`, `seekVideoTo`, `captureCurrentFrame`, `captureAllSections` with `seeked` + `readyState >= 3` + 5-second timeout fallback + `350ms` settle + `try/finally` playback restoration, and `createCaptureBridge`) and add `src/content/videoCapture.test.ts` verifying `getVideoId` and `formatTimestamp` via `npx vitest run`.
- [x] 2.2 Implement `src/content/index.tsx` creating `#qwerty-shadow-host` (`z-index: 2147483647`), injecting `?inline` Tailwind + KaTeX CSS with `chrome.runtime.getURL` font URL rewriting, mounting `<SidebarApp capture={...} />`, and handling `fullscreenchange` + `yt-navigate-finish`; verify via `npx tsc --noEmit`.

## 3. Askify-Style Sidebar UI & Rich Editor (Track 1C)

- [x] 3.1 Update `src/index.css` with Tailwind layers, Shadow DOM styling, and `@media print` card rules (`break-inside: avoid; page-break-inside: avoid`), and implement `src/sidebar/EditorBlock.tsx` with KaTeX-rendered Preview mode and TipTap + CodeBlockLowlight Edit mode; verify via `npx tsc --noEmit`.
- [x] 3.2 Implement `src/sidebar/SectionCard.tsx` (clickable timestamp badge, editable topic, expandable screenshot modal, `<EditorBlock />`, Q&A box, delete button) and `src/sidebar/SidebarApp.tsx` (pill/panel toggle, missing-API-key inline prompt, Auto-Generate progress flow, `MANUAL_SNAP` & `TOGGLE_SIDEBAR` listeners, debounced `SAVE_LECTURE` autosave); verify via `npx tsc --noEmit`.

## 4. Toolbar Popup & Printable Notes Exporter (Track 1D)

- [x] 4.1 Implement `src/popup/popup.html` and `src/popup/popup.tsx` (`320px` popup with Gemini API key input, `QWERTY_MODEL_OPTIONS` + custom model support persisted in `chrome.storage.local`, active-tab `TOGGLE_SIDEBAR` trigger, and saved lectures list with Open PDF & Delete); verify via `npx tsc --noEmit`.
- [x] 4.2 Implement `src/notes/notes.html` and `src/notes/notes.tsx` (reading `videoId` from URL query, loading `LectureRecord` from `QwertyDB`, bundling `katex/dist/katex.min.css` locally, rendering study guide with print-safe section cards, sticky `print:hidden` toolbar for `window.print()` PDF and `.md` download); verify via `npx tsc --noEmit`.

## 5. Integration, Build & MV3 Asset Audit

- [x] 5.1 Run `npx tsc --noEmit`, `npx vitest run`, and `npm run build`, confirming zero errors, verifying `dist/manifest.json` entries and bundled KaTeX font assets in `dist/assets/`, and confirming zero external CDN `<script>`/`<link>` tags or `eval(` / `new Function(` calls across `src/` and `dist/`.
