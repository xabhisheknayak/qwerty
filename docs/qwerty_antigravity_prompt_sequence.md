# Qwerty — Google Antigravity Prompt Sequence (Gemini 4 Hydrogen)

Paste these prompts in order into Google Antigravity. Follow the **`[Effort]`** tag on each prompt to get maximum quality without burning your `xhigh` quota.

---

## Wave 0: Foundation & Shared Contracts (Run First, Single Agent)
**Setting:** Gemini 4 Hydrogen — **`high`**

```text
Read AGENTS.md and PRODUCT_AND_TECH_STACK.md completely.
You are the Wave 0 Architect Agent for the Chrome Extension "Qwerty".

Create ONLY the foundation files so 4 parallel agents can work simultaneously in Wave 1 without conflicts:
1. manifest.json (Manifest V3, name "Qwerty", permissions: activeTab, storage, unlimitedStorage; host_permissions for youtube.com and generativelanguage.googleapis.com; commands shortcut Alt+S for "manual-snap"; web_accessible_resources for src/notes/notes.html).
2. vite.config.ts (configured with @vitejs/plugin-react and @crxjs/vite-plugin, plus rollup input for src/notes/notes.html).
3. src/types/qwerty.ts containing:
   - QuestionItem, LectureSection, LectureRecord interfaces (exact match to PRODUCT_AND_TECH_STACK.md)
   - QwertySettings interface ({ apiKey: string; model: "gemini-2.5-flash" | "gemini-4-hydrogen" })
   - Strongly typed ChromeMessage union for: ANALYZE_VIDEO, MANUAL_SNAP, TOGGLE_SIDEBAR, OPEN_PDF_EXPORT.
4. src/lib/db.ts using Dexie.js with a "QwertyDB" database and `lectures` table keyed by `videoId`, plus helper functions: saveLecture, getLecture, deleteLecture, listLectures.

Do NOT build UI components, background logic, or content scripts yet.
Verify `npx tsc --noEmit` passes when done.
```

---

## Wave 1: Parallel Multi-Agent Execution (Run All 4 Simultaneously)

Launch 4 separate Antigravity agent sessions at the same time—one for each prompt below.

### Prompt 1A: AI & Background Service Worker
**Setting:** Gemini 4 Hydrogen — **`xhigh`**

```text
Read AGENTS.md and src/types/qwerty.ts.
You are Agent A. Edit ONLY `src/lib/gemini.ts` and `src/background/index.ts`.

1. In `src/lib/gemini.ts`:
   - Build `analyzeLectureVideo(youtubeUrl: string, apiKey: string, model: string): Promise<Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">>`.
   - Call `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`.
   - Pass the YouTube URL using `file_data: { file_uri: youtubeUrl }`.
   - Use `generationConfig: { responseMimeType: "application/json", temperature: 0.2 }`.
   - Write a thorough prompt instructing Gemini to detect EVERY slide change, whiteboard update, diagram, topic shift, and solved question/example, returning exact `timestampSeconds` when the slide is clearest and fully written, Markdown notes with LaTeX math ($...$ / $$...$$), and structured `questions` with step-by-step solutions.
   - Generate unique IDs for each section and validate/parse the JSON safely with clear error messages (e.g., invalid API key, private video, rate limit).

2. In `src/background/index.ts`:
   - Handle `ANALYZE_VIDEO` messages by reading settings from `chrome.storage.local`, calling `analyzeLectureVideo`, and returning `{ ok: true, data }` or `{ ok: false, error }`. Remember to `return true;` for async response.
   - Listen to `chrome.commands.onCommand` for `"manual-snap"` and forward a `MANUAL_SNAP` message to the active YouTube tab.
   - Handle `OPEN_PDF_EXPORT` by opening a new tab to `chrome.runtime.getURL("src/notes/notes.html?videoId=" + videoId)`.

Run `npx tsc --noEmit` to verify your files compile cleanly.
```

### Prompt 1B: YouTube Capture Engine & Shadow DOM Mount
**Setting:** Gemini 4 Hydrogen — **`xhigh`**

```text
Read AGENTS.md and src/types/qwerty.ts.
You are Agent B. Edit ONLY `src/content/videoCapture.ts` and `src/content/index.tsx`.

1. In `src/content/videoCapture.ts`:
   - `getVideoId()`: extracts `v` query param from `window.location.search`.
   - `seekVideoTo(seconds: number)`: seeks YouTube's `<video>` element directly for clickable timestamps.
   - `captureCurrentFrame()`: draws the active `<video>` onto an offscreen `<canvas>` and returns a JPEG data URL at 0.75 quality, along with `currentTime` and formatted `timestampLabel` (`MM:SS` or `HH:MM:SS`).
   - `captureAllSections(sections: LectureSection[], onProgress: (msg: string, pct: number) => void)`: mutes and pauses the video, iterates through every section, seeks to `timestampSeconds`, waits for `seeked` AND `video.readyState >= 3` plus a 350ms settle delay, captures the JPEG screenshot, and restores the user's original `currentTime`, `muted`, and `paused` state in a `try/finally` block.

2. In `src/content/index.tsx`:
   - Inject a Shadow DOM host (`id="qwerty-shadow-host"`) fixed to the right edge of YouTube (`z-index: 2147483647`).
   - Import `../index.css?inline` and inject it as a `<style>` tag inside the shadow root so Tailwind styles are isolated.
   - Mount `<SidebarApp />` (assume it accepts props `{ captureCurrentFrame, captureAllSections, seekVideoTo, getVideoId }`).
   - Listen to `fullscreenchange` and re-append the host to `document.fullscreenElement || document.body` so Qwerty works in fullscreen.
   - Listen to `yt-navigate-finish` to mount/notify when switching YouTube videos on `/watch`.

Do NOT edit `SidebarApp.tsx`—import it cleanly using a typed prop interface.
```

### Prompt 1C: Askify-Style Sidebar UI & TipTap Editor
**Setting:** Gemini 4 Hydrogen — **`high`**

```text
Read AGENTS.md, PRODUCT_AND_TECH_STACK.md, src/types/qwerty.ts, and src/lib/db.ts.
You are Agent C. Edit ONLY `src/index.css` and files inside `src/sidebar/` (`SidebarApp.tsx`, `SectionCard.tsx`, `EditorBlock.tsx`).

Build a sleek, dark-mode-friendly Askify-style floating sidebar for Qwerty:
1. `SidebarApp.tsx`:
   - Accepts props: `{ captureCurrentFrame, captureAllSections, seekVideoTo, getVideoId }`.
   - Collapsible floating pill button ("Qwerty") when minimized; 400px-wide sleek panel when expanded.
   - Header actions: "Auto-Generate AI Notes" button, "Snap (Alt+S)" button, "Export PDF" button, and Minimize button.
   - On mount and on YouTube video change, load existing `LectureRecord` from Dexie (`getLecture(videoId)`).
   - Auto-Generate flow: sends `ANALYZE_VIDEO` to background -> shows progress bar -> calls `captureAllSections` -> saves to Dexie -> renders sections.
   - Listen for `MANUAL_SNAP` and `TOGGLE_SIDEBAR` messages from `chrome.runtime.onMessage`.
   - Debounced autosave to Dexie whenever any note text or section is edited/deleted.

2. `SectionCard.tsx`:
   - Displays clickable timestamp badge (calls `seekVideoTo(section.timestampSeconds)`), editable topic title, screenshot thumbnail (click to expand), `<EditorBlock />` for notes, and a styled Q&A box for `section.questions`.
   - Delete section button.

3. `EditorBlock.tsx`:
   - Lightweight TipTap rich-text editor (or clean Markdown + live KaTeX preview toggle) allowing inline editing of notes and math equations. Keep it fast inside Shadow DOM.

Verify `npx tsc --noEmit` passes.
```

### Prompt 1D: Toolbar Popup & Web PDF Exporter
**Setting:** Gemini 4 Hydrogen — **`high`**

```text
Read AGENTS.md, src/types/qwerty.ts, and src/lib/db.ts.
You are Agent D. Edit ONLY files inside `src/popup/` and `src/notes/`.

1. `src/popup/popup.html` & `src/popup/popup.tsx`:
   - Clean 320px popup titled "Qwerty Settings".
   - Password input for Gemini API Key (saved to `chrome.storage.local`).
   - Dropdown to select model: `gemini-2.5-flash` (Fast / Free Tier) or `gemini-4-hydrogen` (Deep Math & Long Lectures).
   - "Toggle Sidebar on Current Video" button (sends `TOGGLE_SIDEBAR` to active tab).
   - List of recently saved lectures from Dexie (`listLectures`) with quick "Open PDF" and "Delete" buttons.

2. `src/notes/notes.html` & `src/notes/notes.tsx`:
   - Reads `videoId` from `window.location.search` and loads the `LectureRecord` directly from Dexie (`getLecture(videoId)`).
   - Renders a crisp, academic study-guide layout: Title, YouTube link, Summary, and each section with timestamp badge, full-width screenshot, Markdown + KaTeX-rendered notes, and highlighted Questions & Solutions box.
   - Sticky top toolbar (hidden in `@media print`) with "Save as PDF" (`window.print()`) and "Download Markdown (.md)" buttons.
   - Strict `@media print` CSS with `break-inside: avoid; page-break-inside: avoid;` on each section card so screenshots and notes never split awkwardly across PDF pages.
   - Bundle KaTeX CSS locally (no CDN links).

Verify `npx tsc --noEmit` passes.
```

---

## Wave 2: Integration, Wiring & Build Verification (Single Agent)
**Setting:** Gemini 4 Hydrogen — **`xhigh`**

```text
Read AGENTS.md. You are the Wave 2 Integrator Agent for Qwerty.
All 4 parallel Wave 1 agents have finished. Now perform full integration and verification:

1. Check prop interfaces between `src/content/index.tsx` and `src/sidebar/SidebarApp.tsx` and ensure every Chrome message type in `src/types/qwerty.ts` matches between sender and receiver.
2. Verify `vite.config.ts` and `manifest.json` properly bundle `src/popup/popup.html`, `src/notes/notes.html`, `src/background/index.ts`, and `src/content/index.tsx` with CRXJS.
3. Verify KaTeX CSS/fonts and Tailwind styles work inside both the Shadow DOM and `src/notes/notes.html` with zero external CDN requests.
4. Run `npx tsc --noEmit` and `npm run build`. Fix any TypeScript, Tailwind, Vite, or CRXJS build errors until `dist/` builds cleanly with zero errors.
5. Summarize what was fixed and confirm `dist/manifest.json` is ready to load unpacked in Chrome.
```

---

## Wave 3: Personal Polish & Edge-Case Hardening (Optional)
**Setting:** Gemini 4 Hydrogen — **`high`**

```text
Review Qwerty for these real-world YouTube edge cases and harden the code:
1. If a user clicks "Auto-Generate AI Notes" before entering an API key, show a clear inline prompt telling them to set their key in the Qwerty toolbar popup.
2. If the YouTube video is paused on a black loading frame or buffering during `captureAllSections`, add a 5-second timeout fallback on `seeked` so capture never hangs forever.
3. Ensure clicking the Qwerty toolbar icon when already on YouTube lets me reopen the sidebar if I closed it.
4. Run `npm run build` and verify everything still compiles cleanly.
```