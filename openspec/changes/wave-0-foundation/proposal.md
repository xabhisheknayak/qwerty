# Proposal

## Why

Qwerty currently exists only as architecture and build documentation inside `docs/`, with no initialized Chrome Extension package, Manifest V3 shell, shared TypeScript contracts, or local persistence layer. Establishing the Wave 0 foundation first freezes the shared types, extension-origin storage boundary, and local Vite + CRXJS build pipeline so Waves 1–3 can be implemented cleanly and in parallel without interface drift or MV3 compliance bugs.

## What Changes

- Initialize the Qwerty Chrome Extension (Manifest V3) TypeScript + React + Tailwind + Vite + CRXJS project configuration, dependencies, and placeholder extension icon (`public/icon128.png`) while preserving existing repository documentation.
- Define `manifest.json` with strict MV3 permissions (`activeTab`, `storage`, `unlimitedStorage`), host permissions restricted to `https://www.youtube.com/*` and `https://generativelanguage.googleapis.com/*`, the `Alt+S` (`manual-snap`) keyboard command, toolbar popup entry, and `web_accessible_resources` for `src/notes/notes.html` and local extension assets.
- Create minimal compile-ready entrypoint stubs for the service worker, content script, popup, and printable notes page so `npx tsc --noEmit` and `npm run build` succeed in Wave 0 without prematurely implementing Wave 1 feature logic.
- Establish the single source of truth in `src/types/qwerty.ts` for lecture entities (`QuestionItem`, `LectureSection`, `LectureRecord`), user settings (`QwertySettings`), the content-to-sidebar `CaptureBridge` interface, and the `ChromeMessage` union (including lecture CRUD messages so the content script delegates IndexedDB operations to the extension origin).
- Implement `src/lib/db.ts` backed by Dexie.js (`QwertyDB`) with a `lectures` store keyed by `videoId` and typed helpers (`saveLecture`, `getLecture`, `deleteLecture`, `listLectures`).

## Capabilities

### New Capabilities
- `extension-shell`: Manifest V3 extension configuration, minimal permissions and commands, 100% locally bundled Vite + CRXJS + Tailwind build pipeline, and compile/bundle verification.
- `lecture-storage`: Local IndexedDB persistence (`QwertyDB` via Dexie.js) scoped to the extension origin for storing and retrieving `LectureRecord` notebooks and base64 JPEG section screenshots by `videoId`.
- `extension-messaging`: Shared TypeScript contracts in `src/types/qwerty.ts` defining `LectureRecord`, `LectureSection`, `QuestionItem`, `QwertySettings`, `CaptureBridge`, and the `ChromeMessage` request/response union across content script, background worker, popup, and notes viewer.

### Modified Capabilities
<!-- None: this is the initial project foundation and no specs exist yet. -->

## Impact

- **New Project & Build Files:** `package.json`, `tsconfig.json`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `manifest.json`, `public/icon128.png`, `src/index.css`.
- **New Foundation Source Files:** `src/types/qwerty.ts`, `src/lib/db.ts`, plus minimal Wave 0 entrypoint stubs (`src/background/index.ts`, `src/content/index.tsx`, `src/popup/popup.html`, `src/popup/popup.tsx`, `src/notes/notes.html`, `src/notes/notes.tsx`) to keep `npm run build` green before Wave 1 feature implementation.
- **Dependencies:** `react`, `react-dom`, `dexie`, `lucide-react`, `katex`, `marked`, `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-code-block-lowlight`, `@tiptap/extension-mathematics`, plus dev dependencies `typescript`, `vite`, `@vitejs/plugin-react`, `@crxjs/vite-plugin`, `@types/chrome`, `tailwindcss`, `postcss`, `autoprefixer`.
- **Assumptions Recorded for Wave 0:**
  - `QwertyDB` lives under the `chrome-extension://` origin (accessed by `background`, `popup`, and `notes`) rather than `https://www.youtube.com`, with the content-script sidebar reading/writing via `ChromeMessage` RPC.
  - `CaptureBridge` is passed as a single `capture: CaptureBridge` prop contract matching `docs/parallel_agentic_coding_playbook.md`.
  - `QwertySettings.model` defaults to valid Gemini Developer API model identifiers (`"gemini-2.5-flash"` and `"gemini-2.5-pro"`, while permitting a string override) instead of the Antigravity UI name `"gemini-4-hydrogen"`.
