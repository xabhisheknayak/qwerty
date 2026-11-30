---
name: tiptap-katex-dexie
description: >-
  Shadow DOM Askify-style lecture sidebar, TipTap rich-text + CodeBlockLowlight editor,
  local KaTeX math rendering, and Dexie.js IndexedDB persistence via extension RPC.
  Use when editing src/sidebar/*, src/lib/markdown.ts, src/lib/db.ts, or src/index.css.
---

# TipTap, KaTeX & Dexie Skill

Use this skill when implementing Qwerty's in-page notebook sidebar, section cards, rich editor, or IndexedDB persistence.

## Architecture & Conventions

1. **Collapsible Askify-Style Sidebar (`src/sidebar/SidebarApp.tsx`)**
   - Accept `CaptureBridge` (`{ getVideoId, seekVideoTo, captureCurrentFrame, captureAllSections }`) and optional active `videoId` / navigation props.
   - Minimized state: compact floating pill (`"Qwerty"`).
   - Expanded state: sleek `400px`-wide dark-mode-friendly panel fixed to the right edge with high contrast and isolated Tailwind styling.
   - Header controls: **Auto-Generate AI Notes**, **Snap (Alt+S)**, **Export PDF**, and **Minimize**.
   - Inline missing-API-key banner: if `ANALYZE_VIDEO` returns `MISSING_API_KEY`, show a clear inline callout instructing the user to add their Gemini API key in the Qwerty toolbar popup.
   - Listen for `chrome.runtime.onMessage` (`MANUAL_SNAP`, `TOGGLE_SIDEBAR`) and sync with `yt-navigate-finish` video changes.

2. **Extension-Origin Persistence (`GET_LECTURE` / `SAVE_LECTURE`)**
   - Content scripts run on `https://www.youtube.com`, whose IndexedDB is separate from `chrome-extension://`.
   - Always load and save `LectureRecord` from the sidebar via `chrome.runtime.sendMessage` (`GET_LECTURE`, `SAVE_LECTURE`, `OPEN_PDF_EXPORT`) so `QwertyDB` (`src/lib/db.ts`) remains unified across sidebar, popup, and `notes.html`.
   - Debounce autosaves (e.g., `500ms`) whenever notes, topics, or sections change.

3. **Section Cards (`src/sidebar/SectionCard.tsx`)**
   - Clickable timestamp badge calling `seekVideoTo(section.timestampSeconds)`.
   - Editable topic heading, clickable screenshot thumbnail (with lightweight lightbox/modal zoom), `<EditorBlock />`, styled Q&A box for `section.questions`, and delete section button.

4. **TipTap + KaTeX Editor (`src/sidebar/EditorBlock.tsx`)**
   - Support **Preview** mode using `renderMarkdownWithKatex(notesMarkdown)` from `src/lib/markdown.ts` (renders Markdown, code blocks, and `$...$` / `$$...$$` LaTeX locally with zero CDN requests).
   - Support **Edit** mode using `@tiptap/react` (`StarterKit`, `CodeBlockLowlight` with `lowlight`, plus Markdown/LaTeX source toggle or direct sync) so editing inside Shadow DOM stays fast and canonical `notesMarkdown` is preserved for IndexedDB and PDF export.
