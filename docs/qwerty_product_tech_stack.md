# Qwerty — Product Specification, Architecture Decisions & Full Tech Stack

**Qwerty** is a personal-first, AI-native Chrome Extension for YouTube lectures. Inspired by Askify's frictionless in-page note-taking workflow, Qwerty goes further by using **Gemini AI** to autonomously detect every slide, whiteboard update, topic change, and solved problem—auto-seeking the video to capture crisp screenshots and compiling everything into an editable notebook and searchable Web PDF.

---

## 1. Core Features

1. **Autonomous Full-Lecture Capture:** One click sends the active YouTube URL to Gemini, receives a structured JSON timeline of every topic/slide/question, auto-seeks the `<video>` element, captures clean screenshots, and populates the notebook automatically.
2. **Askify-Style In-Page Sidebar:** A collapsible, draggable floating sidebar injected directly into YouTube via **Shadow DOM**, staying visible in both normal and fullscreen modes without CSS conflicts.
3. **Rich Editor with Math & Code:** Powered by **TipTap** + **KaTeX** so whiteboard equations render cleanly in LaTeX and programming lectures show syntax-highlighted code blocks.
4. **Clickable Timestamps:** Clicking any timestamp badge (e.g., `[14:22]`) immediately seeks the YouTube player to that exact second.
5. **Manual Snap & Edit:** Press `Alt+S` (or click Snap) anytime while watching to insert a timestamped screenshot manually alongside the AI notes.
6. **Q&A & Problem Extraction:** Automatically extracts every question/example the teacher solves, paired with step-by-step solutions.
7. **Searchable Web PDF Export:** Opens a clean print-formatted web view (`notes.html`) with `@media print` page-break protection and triggers native Chrome **Save as PDF**.
8. **Offline Local Persistence:** Saves all lectures and screenshots locally in **IndexedDB** so notes persist across sessions with zero cloud cost.

---

## 2. Key Architectural Decisions (ADRs)

| Decision | Choice Made | Why (Rationale) |
| :--- | :--- | :--- |
| **UI Isolation** | **Shadow DOM** injected by `content.jsx` | Prevents YouTube's dark/light CSS from breaking Tailwind styles, while allowing easy re-parenting into `document.fullscreenElement` during fullscreen playback (unlike `sidePanel`). |
| **Local Storage** | **IndexedDB (`Dexie.js`)** | `chrome.storage.local` hits a 10 MB quota fast when storing base64 screenshots. IndexedDB handles hundreds of lectures and gigabytes of compressed images smoothly. |
| **Screenshot Format** | **JPEG (`quality: 0.75`)** via `<canvas>` | Cuts image size by ~75% compared to PNG while keeping slide text and equations sharp. |
| **PDF Generation** | **HTML + `@media print` (`window.print()`)** | Produces selectable, searchable text and crisp LaTeX rendering without `jsPDF` font/layout bugs or screenshots getting sliced mid-page. |
| **AI Mode (Personal)** | **BYOK (Bring Your Own Key)** in `chrome.storage.local` | Zero backend hosting cost and instant setup for personal use. API calls stay isolated in `background.js`. |
| **Bundler** | **Vite + `@crxjs/vite-plugin`** | Native React + Tailwind bundling with Manifest V3 support and instant Hot Module Replacement (HMR). |
| **No Remote Code** | **100% Local Bundled Assets** | Strictly complies with Chrome Manifest V3 CSP rules (no CDN scripts for KaTeX, TipTap, or fonts). |

---

## 3. Full Tech Stack

### Extension Core & Build
* **Platform:** Chrome Extensions **Manifest V3**
* **Language:** TypeScript (`.ts` / `.tsx`) — *strongly recommended for multi-agent work so agents share strict interfaces without breaking each other's code*
* **Build Tool:** `vite` + `@crxjs/vite-plugin`
* **Package Manager:** `npm` (or `pnpm`)

### Frontend & Editor
* **UI Library:** `react` + `react-dom`
* **Styling:** `tailwindcss` (injected into Shadow DOM via Vite `?inline` import)
* **Icons:** `lucide-react`
* **Rich Text Editor:** `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-image`, `@tiptap/extension-code-block-lowlight`
* **Math Rendering:** `katex` + `@tiptap/extension-mathematics` (bundled locally)

### Storage & Media
* **Local Database:** `dexie` (IndexedDB wrapper)
* **Settings Storage:** `chrome.storage.local` (stores Gemini API key, user preferences, active model)
* **Frame Capture:** Native Browser HTML5 `<canvas>` + YouTube `<video>` API

### AI Engine
* **Provider:** Google Gemini API (`generativelanguage.googleapis.com`)
* **Recommended Models inside Qwerty:**
  * `gemini-2.5-flash` (Fast, free-tier friendly in Google AI Studio, great for 1-hour lectures)
  * `gemini-4-hydrogen` (Higher accuracy on dense math/whiteboards and complex 2+ hour lectures)
* **Output Mode:** Structured JSON (`responseMimeType: "application/json"`)

---

## 4. Shared Data Contracts (Source of Truth)

All agents must strictly adhere to these TypeScript types (stored in `src/types/qwerty.ts`):

```typescript
export interface QuestionItem {
  question: string;
  solution: string;
}

export interface LectureSection {
  id: string;
  timestampSeconds: number;
  timestampLabel: string; // e.g., "04:15"
  topic: string;
  notesMarkdown: string;  // Markdown + LaTeX ($...$ / $$...$$)
  questions: QuestionItem[];
  screenshotDataUrl?: string; // base64 JPEG (0.75 quality)
  isManualSnap?: boolean;
}

export interface LectureRecord {
  videoId: string;        // Primary key (e.g., "dQw4w9WgXcQ")
  videoUrl: string;
  videoTitle: string;
  summary: string;
  sections: LectureSection[];
  updatedAt: number;
}
```