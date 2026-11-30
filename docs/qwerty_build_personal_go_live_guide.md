# Qwerty — Step-by-Step Build & Personal Go-Live Guide

Follow this guide to initialize **Qwerty**, build it with Google Antigravity, test it on real YouTube lectures, and take it live for your personal use.

---

## 1. Prerequisites

* **Node.js** v20+ installed
* **Google Chrome** (latest)
* **Google Antigravity** (with Gemini 4 Hydrogen access)
* **Gemini API Key** from Google AI Studio (for Qwerty to analyze YouTube videos)

---

## 2. Repository Initialization

Create the `qwerty` project folder and install the full tech stack:

```bash
npm create vite@latest qwerty -- --template react-ts
cd qwerty
npm install

# Extension bundler & styling
npm install -D @crxjs/vite-plugin@beta tailwindcss postcss autoprefixer @types/chrome

# Core app dependencies
npm install dexie lucide-react katex marked
npm install @tiptap/react @tiptap/pm @tiptap/starter-kit @tiptap/extension-image

npx tailwindcss init -p
```

Drop these five Markdown files into the root of `qwerty/`:
* `AGENTS.md`
* `PRODUCT_AND_TECH_STACK.md`
* `BUILD_AND_DEPLOY_GUIDE.md`
* `SKILLS_AND_MULTI_AGENT.md`
* `ANTIGRAVITY_PROMPTS.md`

---

## 3. Target Folder Structure

```text
qwerty/
├── AGENTS.md
├── manifest.json
├── vite.config.ts
├── tailwind.config.js
├── public/
│   └── icon128.png
├── src/
│   ├── types/
│   │   └── qwerty.ts              # Shared TS interfaces & message types
│   ├── lib/
│   │   ├── db.ts                  # Dexie.js IndexedDB store
│   │   └── gemini.ts              # Gemini API client & JSON prompt builder
│   ├── background/
│   │   └── index.ts               # MV3 service worker (message router + AI calls)
│   ├── content/
│   │   ├── index.tsx              # Shadow DOM mount + fullscreen & SPA listeners
│   │   └── videoCapture.ts        # Auto-seek, readyState check, canvas JPEG snap
│   ├── sidebar/
│   │   ├── SidebarApp.tsx         # Floating/collapsible Askify-style panel
│   │   ├── SectionCard.tsx        # Timestamp badge + screenshot + notes + Q&A
│   │   └── EditorBlock.tsx        # TipTap + KaTeX inline note editor
│   ├── popup/
│   │   ├── popup.html
│   │   └── popup.tsx              # API key settings, model picker, toggle sidebar
│   └── notes/
│       ├── notes.html             # Printable Web PDF viewer
│       └── notes.tsx              # Loads LectureRecord from IndexedDB -> Print PDF
```

---

## 4. Build Workflow in Antigravity

1. **Wave 0 (Foundation):** Run Prompt 0 from `ANTIGRAVITY_PROMPTS.md` to generate `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, and `src/lib/db.ts`.
2. **Wave 1 (Parallel Multi-Agent Build):** Launch 4 agents simultaneously using Prompts 1A, 1B, 1C, and 1D. Because each agent owns separate files, they will not overwrite each other.
3. **Wave 2 (Integration):** Run Prompt 2 (`xhigh`) to wire message passing, fix any TypeScript/Vite build errors, and verify `npm run build`.
4. **Wave 3 (Verification & Polish):** Run Prompt 3 to verify fullscreen mode, keyboard shortcut `Alt+S`, and PDF page breaks.

---

## 5. Testing Checklist (Before Going Live)

Run `npm run build`, load `dist/` into Chrome, and test these 6 real-world scenarios:

- [ ] **Short Lecture (5–15 min):** Click **Generate Notes**. Verify Gemini returns valid JSON and every slide screenshot matches the topic.
- [ ] **Clickable Timestamps:** Click 3 different timestamps in the sidebar and confirm YouTube jumps to the exact second.
- [ ] **Manual Snap (`Alt+S`):** Press `Alt+S` mid-video and confirm a new screenshot block is inserted at the current timestamp.
- [ ] **Fullscreen Mode:** Enter YouTube Fullscreen and confirm the Qwerty sidebar stays accessible and does not disappear behind the player.
- [ ] **SPA Navigation:** Click a different video in YouTube's sidebar *without refreshing the page*. Confirm Qwerty switches to the new `videoId` and loads/clears notes properly.
- [ ] **Web PDF Export:** Click **Export PDF**, open Chrome's Print Preview (`Save as PDF`), and confirm images are not cut in half across pages and all text is selectable.

---

## 6. Going Live for Personal Use

### Option A: Instant Local Install (Recommended — 5 Minutes, Free)
1. Run the production build:
   ```bash
   npm run build
   ```
2. Open Chrome and go to `chrome://extensions/`.
3. Turn ON **Developer mode** (top-right).
4. Click **Load unpacked** and select `qwerty/dist`.
5. Pin **Qwerty** to your Chrome toolbar, click its icon, paste your Gemini API key, and start studying.
6. **Updating later:** Whenever you tweak code, run `npm run build` and click the reload icon on Qwerty inside `chrome://extensions/`.

### Option B: Chrome Web Store — Unlisted (Cross-Device Sync — $5 One-Time)
If you use Chrome across a laptop and desktop and want automatic sync without Developer Mode warnings:
1. Register at the Chrome Web Store Developer Dashboard ($5 one-time fee).
2. Run `npm run build` and zip the **contents** of `dist/` (`manifest.json` must be at the zip root).
3. Upload the `.zip`, add a `128x128` icon and 2 screenshots.
4. Under **Distribution -> Visibility**, select **Unlisted** (only people with the direct link can install it).
5. Submit for review (usually approved in 1–3 business days).