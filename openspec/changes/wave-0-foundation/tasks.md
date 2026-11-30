# Tasks

## 1. Project Initialization & Build Configuration

- [x] 1.1 Create `package.json` with Qwerty runtime dependencies (`react`, `react-dom`, `dexie`, `lucide-react`, `katex`, `marked`, `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-code-block-lowlight`, `@tiptap/extension-mathematics`) and dev dependencies (`typescript`, `vite`, `@vitejs/plugin-react`, `@crxjs/vite-plugin`, `@types/chrome`, `tailwindcss@^3.4`, `postcss`, `autoprefixer`, `vitest`, `fake-indexeddb`), run `npm install`, and verify lockfile and `node_modules` installation succeeds with exit code 0.
- [x] 1.2 Create `tsconfig.json`, `tailwind.config.js`, `postcss.config.js`, `src/index.css`, and `vite.config.ts` (configuring React, CRXJS with `manifest.json`, and Rollup input for `src/notes/notes.html`), and verify TypeScript config resolves cleanly via `npx tsc --showConfig`.

## 2. Manifest V3 Shell & Minimal Entrypoint Stubs

- [x] 2.1 Create `public/icon128.png` (valid 128x128 PNG) and `manifest.json` declaring Manifest V3 permissions (`activeTab`, `storage`, `unlimitedStorage`), host permissions (`https://www.youtube.com/*`, `https://generativelanguage.googleapis.com/*`), the `manual-snap` (`Alt+S`) command, popup/background/content entrypoints, and `web_accessible_resources` (`src/notes/notes.html` and font asset patterns); verify `manifest.json` parses as valid JSON with no extra permissions.
- [x] 2.2 Create minimal compile-ready entrypoint stubs (`src/background/index.ts`, `src/content/index.tsx`, `src/popup/popup.html`, `src/popup/popup.tsx`, `src/notes/notes.html`, `src/notes/notes.tsx`) containing placeholder mounts/exports with zero Wave 1 business logic, and verify every manifest and Rollup entry path exists on disk.

## 3. Shared Contracts & Extension-Origin Storage

- [x] 3.1 Create `src/types/qwerty.ts` exporting `QuestionItem`, `LectureSection`, `LectureRecord`, `QWERTY_MODEL_OPTIONS`, `DEFAULT_MODEL`, `QwertySettings`, `CaptureFrameResult`, `CaptureBridge`, `ChromeMessage` (`ANALYZE_VIDEO`, `MANUAL_SNAP`, `TOGGLE_SIDEBAR`, `OPEN_PDF_EXPORT`, `GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`), and `MessageResponse<T>`; verify `npx tsc --noEmit` passes with zero errors.
- [x] 3.2 Implement `src/lib/db.ts` (`QwertyDB` extending Dexie with `lectures: "videoId, updatedAt"`, exporting `db`, `saveLecture`, `getLecture`, `deleteLecture`, and `listLectures`) and create `src/lib/db.test.ts` using `fake-indexeddb` to verify upsert, fetch, descending `updatedAt` sort, and delete behavior via `npx vitest run`.

## 4. Wave 0 Integration & MV3 Verification

- [x] 4.1 Run `npx tsc --noEmit` and `npm run build`, confirming zero errors and verifying that `dist/manifest.json` exists and every path referenced in `dist/manifest.json` (`service_worker`, `content_scripts`, `default_popup`, `icons`, `web_accessible_resources`) resolves to a built file in `dist/`.
- [x] 4.2 Run a local-bundle and CSP audit across `src/` and `dist/` confirming zero external HTTP/HTTPS `<script>`/`<link>` tags and zero `eval(` / `new Function(` calls in Qwerty source code.
