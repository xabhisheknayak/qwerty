---
name: chrome-mv3-crxjs
description: >-
  Chrome Extension Manifest V3 architecture, Vite + @crxjs/vite-plugin bundling,
  typed Chrome runtime messaging, and CSP-compliant local asset configuration for Qwerty.
  Use when editing manifest.json, vite.config.ts, background service workers, or extension entrypoints.
---

# Chrome MV3 & CRXJS Skill

Use this skill whenever working on Chrome Extension Manifest V3 plumbing, service worker message routing, keyboard shortcuts, or Vite/CRXJS bundling in Qwerty.

## Core Rules

1. **Manifest V3 CSP Compliance**
   - Never inject or link external CDN scripts, stylesheets, or Google Fonts (`unpkg`, `jsdelivr`, `fonts.googleapis.com`).
   - Never use `eval()`, `new Function()`, or inline `<script>` tags in HTML entrypoints.
   - Expose extension pages and bundled font assets needed by content scripts via `web_accessible_resources` in `manifest.json`:
     - `src/notes/notes.html`
     - `assets/*.woff2`, `assets/*.woff`, `assets/*.ttf`

2. **Permissions Hygiene**
   - Keep `permissions` strictly limited to `["activeTab", "storage", "unlimitedStorage"]`.
   - Keep `host_permissions` strictly limited to `["https://www.youtube.com/*", "https://generativelanguage.googleapis.com/*"]`.

3. **Service Worker Async Messaging (`src/background/index.ts`)**
   - Import shared `ChromeMessage` and `MessageResponse<T>` from `src/types/qwerty.ts`.
   - Every `chrome.runtime.onMessage.addListener` handling async work MUST `return true;` synchronously on the listener call so Chrome keeps the response channel open.
   - Always wrap async handlers in `try/catch` and resolve via `sendResponse({ ok: true, data })` or `sendResponse({ ok: false, error: message })`.
   - Support all Qwerty RPC routes:
     - `ANALYZE_VIDEO`: read `qwerty_settings` / `apiKey` & `model` from `chrome.storage.local`, call `analyzeLectureVideo`, return lecture payload.
     - `OPEN_PDF_EXPORT`: open `chrome.runtime.getURL("src/notes/notes.html?videoId=" + encodeURIComponent(videoId))` via `chrome.tabs.create`.
     - `GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`: execute against extension-origin `QwertyDB` (`src/lib/db.ts`) so content scripts never hit `youtube.com`-origin IndexedDB.

4. **Commands (`Alt+S`)**
   - Listen to `chrome.commands.onCommand` for `"manual-snap"`.
   - Query the active tab in the current window (`chrome.tabs.query({ active: true, currentWindow: true })`) and send `{ type: "MANUAL_SNAP" }` via `chrome.tabs.sendMessage`.

5. **Verification**
   - Run `npx tsc --noEmit` and `npm run build`.
   - Confirm `dist/manifest.json` exists and every path it references (`service_worker`, `content_scripts`, `default_popup`, `icons`, `web_accessible_resources`) resolves to a built file in `dist/`.
