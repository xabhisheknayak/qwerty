# Qwerty

**An AI-native, personal-first Chrome Extension (Manifest V3) for turning YouTube lectures into structured, illustrated study notebooks and searchable Web PDFs.**

Inspired by Askify's frictionless in-page workflow, Qwerty injects a collapsible **Shadow DOM** sidebar directly onto YouTube and pairs **Google Gemini** multimodal video analysis with automated frame capture—detecting slide changes, whiteboard updates, topic shifts, and solved problems, auto-seeking the player to capture crisp JPEG snapshots, and saving everything locally in **IndexedDB**.

> **Repository Status:** This repository currently contains the complete product specification, architecture decisions, Manifest V3 agent rules, and multi-agent build blueprints inside [`docs/`](docs/). The Chrome extension source files (`package.json`, `manifest.json`, `src/`) have not been scaffolded yet—follow the [Build & Setup Guide](#getting-started) below to initialize and generate the extension.

---

## Core Features

- **Autonomous Full-Lecture Capture:** Sends the active YouTube URL to Gemini (`responseMimeType: "application/json"`), receives a timestamped timeline of topics, slides, and solved problems, auto-seeks the `<video>` element safely, captures screenshots, and builds your notebook automatically.
- **Askify-Style Shadow DOM Sidebar:** Collapsible floating panel (`400px` expanded, pill button when minimized) injected into YouTube with isolated Tailwind styling and automatic re-parenting into `document.fullscreenElement` for fullscreen playback.
- **Rich Editor with Math & Code:** Inline note editing powered by **TipTap** + locally bundled **KaTeX** (`$...$` / `$$...$$`) and syntax-highlighted code blocks.
- **Clickable Timestamps:** Click any timestamp badge (e.g., `[14:22]`) to jump the YouTube player straight to that exact second.
- **Manual Snap (`Alt+S`):** Press `Alt+S` (or click **Snap**) anytime during playback to insert a timestamped screenshot card alongside AI-generated notes.
- **Q&A & Problem Extraction:** Extracts solved examples and teacher walkthroughs into structured question/solution blocks.
- **Searchable Web PDF & Markdown Export:** Opens a dedicated extension viewer (`notes.html?videoId=...`) with print-safe `@media print` CSS (`break-inside: avoid`) for native Chrome **Save as PDF**, plus `.md` download.
- **Offline Local Persistence:** Stores full lecture records and compressed screenshots locally in **IndexedDB** via **Dexie.js**—zero backend hosting costs.

---

## Architecture & Tech Stack

### How It Works

```mermaid
flowchart LR
    YT["YouTube /watch Page"] -->|"Shadow DOM Sidebar"| CS["Content Script (videoCapture + index)"]
    CS -->|"ANALYZE_VIDEO"| BG["MV3 Service Worker"]
    BG -->|"file_uri + JSON schema"| GEM["Google Gemini API"]
    GEM -->|"Structured Sections & Timestamps"| BG
    BG -->|"Parsed Timeline"| CS
    CS -->|"Mute, Pause, Seek, Canvas JPEG (0.75)"| YT
    CS -->|"Save LectureRecord"| IDB[("IndexedDB via Dexie.js")]
    IDB -->|"Read by videoId"| PDF["notes.html (@media print PDF / .md)"]
```

### Tech Stack & Key Decisions

| Layer | Choice | Rationale / Details |
| :--- | :--- | :--- |
| **Platform** | Chrome Extensions **Manifest V3** | Strict CSP compliance; 100% locally bundled assets (no external CDN scripts, CSS, or fonts) |
| **Language & Build** | TypeScript, **Vite**, `@crxjs/vite-plugin` | Strict shared types (`src/types/qwerty.ts`) with React + Tailwind bundling and HMR |
| **UI & Styling** | React, **Tailwind CSS** (`?inline`), `lucide-react` | Injected inside Shadow DOM (`#qwerty-shadow-host`) to avoid CSS leaks with YouTube |
| **Rich Editor & Math** | **TipTap**, **KaTeX**, `marked` | Fast inline editing with bundled LaTeX rendering and code blocks |
| **Local Storage** | **Dexie.js** (IndexedDB) + `chrome.storage.local` | IndexedDB stores large `LectureRecord` objects and screenshots; `chrome.storage.local` stores API key, model choice, and UI state |
| **Frame Capture** | HTML5 `<video>` + `<canvas>` | Captures `0.75`-quality JPEG frames after verifying `seeked` + `readyState >= 3` + `350ms` settle buffer, then restores playback state |
| **PDF Export** | HTML + `@media print` (`window.print()`) | Selectable text, crisp KaTeX math, and `page-break-inside: avoid` on section cards |
| **AI Engine (BYOK)** | Google Gemini API (`gemini-2.5-flash` / `gemini-4-hydrogen`) | Bring-Your-Own-Key stored locally; direct requests from the service worker |

---

## Repository Contents

### Current Documentation (`docs/`)

| File | Description |
| :--- | :--- |
| [`docs/qwerty_product_tech_stack.md`](docs/qwerty_product_tech_stack.md) | Product specification, core features, Architecture Decision Records (ADRs), full tech stack, and `src/types/qwerty.ts` data contracts |
| [`docs/qwerty_agents_rules_file.md`](docs/qwerty_agents_rules_file.md) | Non-negotiable Manifest V3 rules, coding standards, multi-agent file ownership matrix, and pre-completion checks |
| [`docs/qwerty_antigravity_prompt_sequence.md`](docs/qwerty_antigravity_prompt_sequence.md) | Wave 0–3 prompt sequence for building Qwerty in Google Antigravity (`high` / `xhigh` effort levels) |
| [`docs/qwerty_build_personal_go_live_guide.md`](docs/qwerty_build_personal_go_live_guide.md) | Prerequisites, npm setup commands, target folder structure, testing checklist, and Chrome deployment options |
| [`docs/qwerty_skills_multi_agent_orchestration.md`](docs/qwerty_skills_multi_agent_orchestration.md) | Domain skills breakdown and parallel multi-agent execution blueprint |

> **Note for Antigravity Prompts:** Several prompts inside `docs/` refer to root filenames such as `AGENTS.md`, `PRODUCT_AND_TECH_STACK.md`, `BUILD_AND_DEPLOY_GUIDE.md`, `SKILLS_AND_MULTI_AGENT.md`, and `ANTIGRAVITY_PROMPTS.md`. In this repository, those documents are located in [`docs/`](docs/) with the `qwerty_*.md` naming above.

### Planned Extension Structure (After Wave 0–2 Build)

```text
qwerty/
├── docs/                          # Product specs, rules, and build guides
├── manifest.json                  # Manifest V3 config (Alt+S command, permissions, notes.html)
├── vite.config.ts                 # Vite + React + @crxjs/vite-plugin + notes.html entry
├── tailwind.config.js
├── public/
│   └── icon128.png
└── src/
    ├── types/
    │   └── qwerty.ts              # Shared TS interfaces & ChromeMessage union
    ├── lib/
    │   ├── db.ts                  # Dexie.js IndexedDB database ("QwertyDB")
    │   └── gemini.ts              # Gemini API client & structured JSON prompt
    ├── background/
    │   └── index.ts               # Service worker (AI calls, Alt+S command, PDF tab)
    ├── content/
    │   ├── index.tsx              # Shadow DOM mount, fullscreen & yt-navigate-finish listeners
    │   └── videoCapture.ts        # Safe seek, readyState check, JPEG canvas capture
    ├── sidebar/
    │   ├── SidebarApp.tsx         # Collapsible Askify-style panel & autosave
    │   ├── SectionCard.tsx        # Timestamp badge, thumbnail, notes & Q&A box
    │   └── EditorBlock.tsx        # TipTap + KaTeX inline editor
    ├── popup/
    │   ├── popup.html
    │   └── popup.tsx              # API key settings, model selector, saved lectures list
    └── notes/
        ├── notes.html             # Printable study-guide shell
        └── notes.tsx              # Loads LectureRecord from IndexedDB -> PDF / Markdown
```

---

## Getting Started

### Prerequisites

- **Node.js** v20+
- **Google Chrome** (latest)
- **Gemini API Key** from [Google AI Studio](https://aistudio.google.com/)
- **Google Antigravity** (optional, for automated multi-agent code generation using [`docs/qwerty_antigravity_prompt_sequence.md`](docs/qwerty_antigravity_prompt_sequence.md))

### 1. Initialize Dependencies

Scaffold the Vite + React + TypeScript project and install the extension stack (see [`docs/qwerty_build_personal_go_live_guide.md`](docs/qwerty_build_personal_go_live_guide.md) and [`docs/qwerty_product_tech_stack.md`](docs/qwerty_product_tech_stack.md)). If you already cloned this repository, either scaffold into `.` or preserve [`docs/`](docs/) and `README.md` when initializing:

```bash
npm create vite@latest qwerty -- --template react-ts
cd qwerty
npm install

# Extension bundler & styling
npm install -D @crxjs/vite-plugin@beta tailwindcss postcss autoprefixer @types/chrome

# Core app dependencies
npm install dexie lucide-react katex marked
npm install @tiptap/react @tiptap/pm @tiptap/starter-kit @tiptap/extension-image

# Optional TipTap extensions referenced in the tech stack spec
npm install @tiptap/extension-code-block-lowlight @tiptap/extension-mathematics

npx tailwindcss init -p
```

### 2. Build via Multi-Agent Waves

Qwerty is structured for conflict-free parallel development with disjoint file ownership (see [`docs/qwerty_agents_rules_file.md`](docs/qwerty_agents_rules_file.md) and [`docs/qwerty_skills_multi_agent_orchestration.md`](docs/qwerty_skills_multi_agent_orchestration.md)):

1. **Wave 0 — Foundation:** Create `manifest.json`, `vite.config.ts`, `src/types/qwerty.ts`, and `src/lib/db.ts`.
2. **Wave 1 — Parallel Modules:** Implement four isolated tracks simultaneously:
   - **Agent A (AI & Background):** `src/lib/gemini.ts`, `src/background/index.ts`
   - **Agent B (YouTube Capture):** `src/content/videoCapture.ts`, `src/content/index.tsx`
   - **Agent C (Sidebar UI & Editor):** `src/sidebar/*`, `src/index.css`
   - **Agent D (Popup & PDF Export):** `src/popup/*`, `src/notes/*`
3. **Wave 2 — Integration & Verification:** Wire message contracts and verify the build:
   ```bash
   npx tsc --noEmit
   npm run build
   ```
4. **Wave 3 — Hardening:** Add missing-API-key inline prompts, `seeked` timeout fallbacks, and toolbar sidebar reopening.

### 3. Load Unpacked in Chrome

1. Run `npm run build` to generate `dist/manifest.json`.
2. Open `chrome://extensions/` in Google Chrome.
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the `dist/` directory.
5. Pin **Qwerty** to your toolbar, open the popup to paste your Gemini API key and choose a model (`gemini-2.5-flash` or `gemini-4-hydrogen`), then open any YouTube video.

> For cross-device sync via an **Unlisted** Chrome Web Store listing, see Option B in [`docs/qwerty_build_personal_go_live_guide.md`](docs/qwerty_build_personal_go_live_guide.md#L114-L120).

---

## Usage & Verification Checklist

Once built and loaded in Chrome, verify these core workflows:

- **Generate AI Notes:** Click **Auto-Generate AI Notes** in the sidebar on a YouTube lecture and verify sections, screenshots, notes, and Q&A populate cleanly.
- **Timestamp Jumping:** Click timestamp badges in the sidebar to seek directly to the corresponding video moment.
- **Manual Snap:** Press `Alt+S` during playback to capture and insert a screenshot section at the current timestamp.
- **Fullscreen Persistence:** Toggle YouTube fullscreen mode and confirm the Shadow DOM sidebar stays visible above the player.
- **SPA Video Switching:** Navigate to another YouTube video without refreshing the page (`yt-navigate-finish`) and confirm the active `videoId` and saved notes update.
- **PDF & Markdown Export:** Click **Export PDF** to open `notes.html`, verify equations and screenshots avoid mid-page breaks in Print Preview (**Save as PDF**), or download Markdown (`.md`).

---

## Privacy, Security & MV3 Compliance

- **Zero External CDNs or Remote Code:** All UI frameworks, TipTap modules, KaTeX CSS/fonts, and icons are bundled locally via npm (no `eval()`, no `new Function()`).
- **Local-First Data:** Lectures and base64 JPEG screenshots remain inside your browser's IndexedDB (`QwertyDB`); your Gemini API key and preferences stay in `chrome.storage.local`.
- **Minimal Permissions:** Uses only `activeTab`, `storage`, `unlimitedStorage`, and host permissions scoped to `https://www.youtube.com/*` and `https://generativelanguage.googleapis.com/*`.
