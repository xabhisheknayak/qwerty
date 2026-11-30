# AGENTS.md — Qwerty Chrome Extension

This file defines mandatory rules, architecture boundaries, and coding standards for all AI agents working on **Qwerty**. Read [docs/qwerty_product_tech_stack.md](docs/qwerty_product_tech_stack.md) and [src/types/qwerty.ts](src/types/qwerty.ts) before making architectural changes.

---

## 1. Project Identity
* **Name:** Qwerty
* **Type:** Chrome Extension (Manifest V3) built with Vite + CRXJS + React + TypeScript + Tailwind CSS.
* **Purpose:** Autonomous YouTube lecture slide/topic detection via Gemini API, auto-seeking screenshot capture, Askify-style Shadow DOM editor, IndexedDB storage, and Web PDF / Markdown export.

---

## 2. Non-Negotiable Manifest V3 Rules
1. **NO Remote Code:** Never load scripts, CSS, or fonts from external CDNs (`unpkg`, `jsdelivr`, Google Fonts, etc.). Bundle everything locally via `npm`.
2. **NO `eval()` or `new Function()`:** Strictly forbidden by MV3 Content Security Policy.
3. **Async Chrome Messaging:** Every `chrome.runtime.onMessage.addListener` that performs async work MUST `return true;` synchronously so the message port stays open, and respond with `MessageResponse<T>` (`{ ok: true, data }` or `{ ok: false, error }`).
4. **Permissions Hygiene:** Only use `activeTab`, `storage`, `unlimitedStorage`, and host permissions for `https://www.youtube.com/*` and `https://generativelanguage.googleapis.com/*`.

---

## 3. Coding & Architecture Standards
* **Single Source of Truth for Types:** All shared data models, settings types, `CaptureBridge`, and `ChromeMessage` union live in `src/types/qwerty.ts`. Never duplicate interfaces in other files.
* **Shadow DOM Styling:** All sidebar CSS (`src/index.css?inline` and `katex/dist/katex.min.css?inline`) must be imported using Vite's `?inline` suffix and injected into the Shadow DOM `<style>` tag (rewriting KaTeX font `url(...)` paths with `chrome.runtime.getURL(...)` so YouTube's origin does not intercept asset loads).
* **Storage Separation:**
  * Use `chrome.storage.local` ONLY for lightweight config (`apiKey`, `model`, `sidebarOpen`).
  * Use **Dexie.js (`src/lib/db.ts`)** inside extension-origin contexts (`background`, `popup`, `notes`) for all `LectureRecord` objects and base64 screenshots. Content scripts on `youtube.com` must access `QwertyDB` via background messaging (`GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`).
* **Video Seeking Safety:** Always mute and pause the `<video>` before auto-seeking, wait for the `seeked` event (with a 5-second timeout fallback) AND `video.readyState >= 3` plus a `350ms` settle buffer, capture JPEG at `0.75` quality, and restore the user's original `currentTime`, `muted`, and `paused` state inside a `try/finally` block.
* **YouTube SPA Handling:** Listen for `yt-navigate-finish` to detect video changes without full page reloads, and `fullscreenchange` to re-parent `#qwerty-shadow-host` into `document.fullscreenElement || document.body`. Always extract `videoId` from `new URLSearchParams(window.location.search).get("v")`.

---

## 4. Multi-Agent File Ownership Matrix

When multiple agents run in parallel, **each agent MUST ONLY edit files inside its assigned scope**. Do not touch files owned by another agent.

| Agent Role | Owned Files / Directories | Read-Only Access |
| :--- | :--- | :--- |
| **Agent A (AI & Background)** | `src/lib/gemini.ts`, `src/lib/gemini.test.ts`, `src/lib/markdown.ts`, `src/lib/markdown.test.ts`, `src/lib/time.ts`, `src/background/index.ts` | `src/types/qwerty.ts`, `src/lib/db.ts` |
| **Agent B (YouTube Capture)** | `src/content/videoCapture.ts`, `src/content/videoCapture.test.ts`, `src/content/index.tsx` | `src/types/qwerty.ts`, `src/lib/time.ts`, `src/sidebar/SidebarApp.tsx` |
| **Agent C (Sidebar UI & Editor)** | `src/sidebar/*`, `src/index.css` | `src/types/qwerty.ts`, `src/lib/markdown.ts`, `src/lib/time.ts` |
| **Agent D (Popup & PDF Export)** | `src/popup/*`, `src/notes/*` | `src/types/qwerty.ts`, `src/lib/db.ts`, `src/lib/markdown.ts` |
| **Integrator Agent (Wave 0 & 2)** | `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, `src/lib/db.ts`, `openspec/*` | All files |

---

## 5. Verification Checklist Before Finishing Any Task
Before reporting completion, every agent or integrator must verify:
1. `npx tsc --noEmit` passes with zero TypeScript errors.
2. `npx vitest run` passes all unit tests.
3. `npm run build` succeeds and generates `dist/manifest.json` with all referenced assets present in `dist/`.
4. Zero external CDN `<script>`/`<link>` tags and zero `eval(` / `new Function(` calls in `src/` and `dist/`.
