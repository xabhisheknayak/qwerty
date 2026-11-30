# AGENTS.md — Qwerty Chrome Extension

This file defines mandatory rules, architecture boundaries, and coding standards for all AI agents working on **Qwerty**. Read `PRODUCT_AND_TECH_STACK.md` before making architectural changes.

---

## 1. Project Identity
* **Name:** Qwerty
* **Type:** Chrome Extension (Manifest V3) built with Vite + CRXJS + React + TypeScript + Tailwind CSS.
* **Purpose:** Autonomous YouTube lecture slide/topic detection via Gemini API, auto-seeking screenshot capture, Askify-style Shadow DOM editor, IndexedDB storage, and Web PDF export.

---

## 2. Non-Negotiable Manifest V3 Rules
1. **NO Remote Code:** Never load scripts, CSS, or fonts from external CDNs (`unpkg`, `jsdelivr`, Google Fonts, etc.). Bundle everything locally via `npm`.
2. **NO `eval()` or `new Function()`:** Strictly forbidden by MV3 Content Security Policy.
3. **Async Chrome Messaging:** Every `chrome.runtime.onMessage.addListener` that performs async work MUST `return true;` synchronously so the message port stays open.
4. **Permissions Hygiene:** Only use `activeTab`, `storage`, `unlimitedStorage`, and host permissions for `https://www.youtube.com/*` and `https://generativelanguage.googleapis.com/*`.

---

## 3. Coding & Architecture Standards
* **Single Source of Truth for Types:** All shared data models and Chrome message payloads live in `src/types/qwerty.ts`. Never duplicate interfaces in other files.
* **Shadow DOM Styling:** All sidebar CSS must be imported using Vite's `?inline` suffix and injected into the Shadow DOM `<style>` tag so YouTube CSS never leaks in or out.
* **Storage Separation:**
  * Use `chrome.storage.local` ONLY for lightweight config (API key, selected model, sidebar open state).
  * Use **Dexie.js (`src/lib/db.ts`)** for all `LectureRecord` objects and base64 screenshots.
* **Video Seeking Safety:** Always mute and pause the `<video>` before auto-seeking, wait for the `seeked` event AND `video.readyState >= 3` plus a `350ms` buffer, capture JPEG at `0.75` quality, and restore the user's original `currentTime`, `muted`, and `paused` state afterward.
* **YouTube SPA Handling:** Listen for `yt-navigate-finish` to detect video changes without full page reloads. Always extract `videoId` from `new URLSearchParams(window.location.search).get("v")`.

---

## 4. Multi-Agent File Ownership Matrix

When multiple agents run in parallel, **each agent MUST ONLY edit files inside its assigned scope**. Do not touch files owned by another agent.

| Agent Role | Owned Files / Directories | Read-Only Access |
| :--- | :--- | :--- |
| **Agent A (AI & Background)** | `src/lib/gemini.ts`, `src/background/index.ts` | `src/types/qwerty.ts` |
| **Agent B (YouTube Capture)** | `src/content/videoCapture.ts`, `src/content/index.tsx` | `src/types/qwerty.ts`, `src/sidebar/SidebarApp.tsx` |
| **Agent C (Sidebar UI & Editor)** | `src/sidebar/*`, `src/index.css` | `src/types/qwerty.ts`, `src/lib/db.ts` |
| **Agent D (Popup & PDF Export)** | `src/popup/*`, `src/notes/*` | `src/types/qwerty.ts`, `src/lib/db.ts` |
| **Integrator Agent (Wave 0 & 2)** | `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, `src/lib/db.ts` | All files |

---

## 5. Verification Checklist Before Finishing Any Task
Before reporting completion, every agent must verify:
1. `npx tsc --noEmit` passes with zero TypeScript errors.
2. `npm run build` succeeds and generates `dist/manifest.json`.
3. No `console.error` or unhandled promise rejections in the modified modules.