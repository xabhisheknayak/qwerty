---
name: print-css-pdf-export
description: >-
  Dedicated extension study-guide viewer (notes.html), @media print PDF page-break protection,
  local KaTeX asset bundling, and Markdown (.md) export.
  Use when editing src/notes/*, src/popup/*, or @media print rules in src/index.css.
---

# Print CSS & PDF Export Skill

Use this skill when building or updating Qwerty's printable study-guide viewer (`src/notes/*`), print stylesheets, or toolbar popup (`src/popup/*`).

## Implementation Guidelines

1. **Study-Guide Viewer (`src/notes/notes.html` & `src/notes/notes.tsx`)**
   - Read `videoId` from `new URLSearchParams(window.location.search).get("videoId")`.
   - Load `LectureRecord` directly from `getLecture(videoId)` in `src/lib/db.ts` (valid because `notes.html` runs on `chrome-extension://`).
   - Show clear loading and not-found states if `videoId` is missing or not stored.
   - Import `../index.css` and `katex/dist/katex.min.css` locally (never link external CDNs).
   - Render document header (title, clickable source YouTube URL, executive summary) and ordered section cards with timestamp badge, full-width screenshot (`<img>`), `renderMarkdownWithKatex(section.notesMarkdown)`, and Q&A solutions box.

2. **Print-Safe `@media print` Layout**
   - Sticky top action bar marked `.no-print` / `print:hidden` with **Save as PDF** (`window.print()`) and **Download Markdown (.md)** (`lectureToMarkdown(lecture)` via `Blob` URL).
   - Ensure `@media print` forces clean white background, readable dark typography, hides `.no-print`, and applies `break-inside: avoid; page-break-inside: avoid;` on `.qwerty-print-section` cards so screenshots and notes never slice across page boundaries.

3. **Toolbar Popup (`src/popup/popup.html` & `src/popup/popup.tsx`)**
   - Fixed `320px`-wide clean UI titled **Qwerty Settings**.
   - Masked Gemini API key input + model selector (`QWERTY_MODEL_OPTIONS` plus custom model option) persisted to `chrome.storage.local`.
   - **Toggle Sidebar on Current Video** button sending `{ type: "TOGGLE_SIDEBAR" }` to the active YouTube tab (showing helpful feedback if not on YouTube).
   - Saved lectures list via `listLectures()` with **Open PDF** (`notes.html?videoId=...`) and **Delete** (`deleteLecture(videoId)`) buttons.
