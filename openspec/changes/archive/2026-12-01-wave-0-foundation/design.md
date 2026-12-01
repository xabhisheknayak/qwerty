# Design

## Context

See `proposal.md` for motivation and scope. The repository currently contains architecture/workflow documentation (`docs/`, `README.md`), `.gitignore`, and OpenSpec scaffolding (`openspec/`), with Node `v22.23.1` and npm `10.9.8` available.

Key constraints shaping Wave 0:
- Chrome Manifest V3 forbids external CDNs and dynamic evaluation (`eval`, `new Function`), and limits permissions to `activeTab`, `storage`, `unlimitedStorage`, and host origins `https://www.youtube.com/*` and `https://generativelanguage.googleapis.com/*`.
- Wave 1 runs four parallel tracks with disjoint file ownership (`src/lib/gemini.ts` + `src/background/index.ts`, `src/content/*`, `src/sidebar/*` + `src/index.css`, and `src/popup/*` + `src/notes/*`). Wave 0 must freeze `src/types/qwerty.ts`, `src/lib/db.ts`, `manifest.json`, and `vite.config.ts` beforehand so Wave 1 compiles independently.
- Build verification requires both `npx tsc --noEmit` and `npm run build` (producing `dist/manifest.json`).

## Goals / Non-Goals

**Goals:**
- Scaffold a working Vite + React + TypeScript + Tailwind + CRXJS Chrome Extension MV3 workspace (`package.json`, `tsconfig.json`, `vite.config.ts`, `tailwind.config.js`, `postcss.config.js`, `manifest.json`, `public/icon128.png`).
- Define canonical shared types in `src/types/qwerty.ts` (`QuestionItem`, `LectureSection`, `LectureRecord`, `QwertySettings`, `CaptureBridge`, `ChromeMessage`, `MessageResponse`).
- Implement `QwertyDB` and CRUD helpers in `src/lib/db.ts` backed by Dexie.js.
- Provide minimal build-only entrypoint stubs (`src/background/index.ts`, `src/content/index.tsx`, `src/popup/popup.html`, `src/popup/popup.tsx`, `src/notes/notes.html`, `src/notes/notes.tsx`, `src/index.css`) so CRXJS + Vite produce a valid `dist/manifest.json` right after Wave 0.

**Non-Goals:**
- Implementing Gemini API prompts/requests (`src/lib/gemini.ts`), full background routing, `<video>` frame capture (`src/content/videoCapture.ts`), Shadow DOM sidebar UI, TipTap editor, popup settings UI, or print-CSS PDF notes renderer (those belong to Waves 1–3).

## Decisions

### 1. Extension-Origin IndexedDB with Message-Bridged Content Access
- **Decision:** Keep `QwertyDB` (Dexie.js) owned by the `chrome-extension://<id>` origin (`background/index.ts`, `popup.tsx`, `notes.tsx`), and add lecture CRUD messages (`GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`) to `ChromeMessage` in `src/types/qwerty.ts`.
- **Rationale:** In Chrome MV3, content scripts share the host page's IndexedDB (`https://www.youtube.com`), whereas extension pages (`popup.html`, `notes.html`) and the service worker read `chrome-extension://<id>` IndexedDB, which is also the only origin covered by `unlimitedStorage`. Bridging the sidebar through `ChromeMessage` ensures the sidebar, popup, and `notes.html?videoId=...` PDF viewer share one persistent database.
- **Alternative Considered:** Letting `SidebarApp` call Dexie directly from the content script. Rejected because `popup.tsx` and `notes.tsx` would see an empty database.

### 2. Unified `CaptureBridge` Interface Over Flat Component Props
- **Decision:** Standardize on `CaptureBridge` (`getVideoId`, `seekVideoTo`, `captureCurrentFrame`, `captureAllSections`) in `src/types/qwerty.ts`, matching `docs/parallel_agentic_coding_playbook.md`, rather than flat props on `SidebarApp`.
- **Rationale:** Resolves the discrepancy between `docs/qwerty_antigravity_prompt_sequence.md` (flat props) and `docs/parallel_agentic_coding_playbook.md` (`CaptureBridge`), giving Wave 1B and Wave 1C a single typed boundary.
- **Alternative Considered:** Flat props on `SidebarAppProps`. Rejected because grouping media operations under `CaptureBridge` keeps UI props concise and easier to mock in tests.

### 3. Valid Gemini Developer API Model Identifiers in `QwertySettings`
- **Decision:** Define `QWERTY_MODEL_OPTIONS` with valid Gemini Developer API model IDs (`"gemini-2.5-flash"` as default and `"gemini-2.5-pro"` for dense/long math lectures), and type `QwertySettings.model` as `string` (with documented preset union `PresetGeminiModel = "gemini-2.5-flash" | "gemini-2.5-pro"`).
- **Rationale:** `docs/qwerty_product_tech_stack.md` referenced `"gemini-4-hydrogen"` (the Antigravity assistant model name) alongside `"gemini-2.5-flash"`. Using real Gemini API identifiers prevents 404 failures against `generativelanguage.googleapis.com` while preserving extensibility.
- **Alternative Considered:** Hardcoding `"gemini-2.5-flash" | "gemini-4-hydrogen"`. Rejected because `"gemini-4-hydrogen"` is not a valid Gemini REST API model ID.

### 4. CRXJS 3 + Vite + Tailwind CSS v3 + Minimal Build Stubs
- **Decision:** Install `@crxjs/vite-plugin@^3.0.0` with `vite`, `@vitejs/plugin-react`, TypeScript, and **Tailwind CSS v3** (`tailwindcss@^3.4`, `postcss`, `autoprefixer`, `tailwind.config.js`), alongside `dexie`, `lucide-react`, `katex`, `marked`, and TipTap v3 packages (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-code-block-lowlight`, `@tiptap/extension-mathematics`). Create a valid `128x128` PNG at `public/icon128.png` and minimal entry stubs referenced by `manifest.json` and `vite.config.ts`.
- **Rationale:** `@crxjs/vite-plugin@3.0.0` supports modern Vite cleanly (`^3` through `^8`), while Tailwind v3 uses `tailwind.config.js` (consistent with the project docs) and avoids Tailwind v4's `@property` CSS rule behavior inside Shadow DOM roots. Minimal entry stubs allow `npm run build` (`vite build`) to verify `dist/manifest.json` in Wave 0 without writing Wave 1 business logic; Wave 1 agents overwrite their owned stub files cleanly.
- **Alternative Considered:** Leaving `src/background/index.ts`, `src/content/index.tsx`, `src/popup/*`, and `src/notes/*` absent in Wave 0. Rejected because CRXJS requires every manifest-declared entry file to exist to verify `npm run build`.

### 5. Dexie Schema & Helper Semantics (`src/lib/db.ts`)
- **Decision:** Define `class QwertyDB extends Dexie` with `lectures!: Table<LectureRecord, string>` and version(1) stores `{ lectures: "videoId, updatedAt" }`. Export `db`, `saveLecture(record)` (stamping `updatedAt: Date.now()` when missing or saving edits), `getLecture(videoId)`, `deleteLecture(videoId)`, and `listLectures()` (`db.lectures.orderBy("updatedAt").reverse().toArray()`).
- **Rationale:** Indexing both `videoId` (primary key) and `updatedAt` supports O(1) lookup by video ID and efficient descending sorting in the popup lecture list.

### 6. `manifest.json` & `vite.config.ts` Wiring
- **Decision:** Configure `manifest.json` (MV3) with `icons: { "128": "icon128.png" }` (served from `public/icon128.png`), `action.default_popup: "src/popup/popup.html"`, `background: { service_worker: "src/background/index.ts", type: "module" }`, `content_scripts` matching `https://www.youtube.com/*` pointing to `["src/content/index.tsx"]`, `commands["manual-snap"]` with `Alt+S`, and `web_accessible_resources` exposing `src/notes/notes.html` and font/CSS assets (`assets/*.woff2`, `assets/*.woff`, `assets/*.ttf`) for `https://www.youtube.com/*`. Configure `vite.config.ts` with `react()`, `crx({ manifest })`, and `build.rollupOptions.input: { notes: "src/notes/notes.html" }`.

## Risks / Trade-offs

- **[Tailwind v3 vs v4 package compatibility]** -> Pin `tailwindcss@^3.4` explicitly during `npm install` rather than bare `tailwindcss` (which resolves to v4) so `tailwind.config.js` and `postcss.config.js` work without v4 config errors.
- **[CRXJS `web_accessible_resources` + Shadow DOM KaTeX fonts]** -> Wave 1C/1D will need to verify bundled KaTeX font URLs resolve from `chrome-extension://` inside YouTube's Shadow DOM; exposing `assets/*.woff*` and `assets/*.ttf` in `manifest.json` prepares the shell without extra Wave 0 complexity.
- **[Message payload size when saving lectures with many JPEG screenshots]** -> `0.75`-quality JPEG crops keep typical 10–30 section lectures within a few MB (well under Chrome's IPC ceiling); if very long lectures grow large later, section-level incremental persistence can be added in Wave 3.
- **[Minimal stubs replaced in Wave 1]** -> Wave 0 stubs must remain trivial placeholders (no AI/UI/capture logic) so Wave 1 agents A–D cleanly own full implementation in their assigned files.
