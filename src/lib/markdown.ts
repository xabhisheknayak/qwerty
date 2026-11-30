import katex from "katex";
import { Marked } from "marked";
import type { LectureRecord } from "../types/qwerty";

interface MathToken {
  placeholder: string;
  tex: string;
  displayMode: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeUrl(href: string | null | undefined, allowDataImage = false): boolean {
  if (!href) return false;
  const normalized = href.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (normalized.startsWith("#") || normalized.startsWith("/")) {
    return true;
  }
  if (/^(https?|mailto):/.test(normalized)) {
    return true;
  }
  if (allowDataImage && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(normalized)) {
    return true;
  }
  return !/^[a-z][a-z0-9+.-]*:/.test(normalized);
}

const safeMarked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ href, text }) {
      if (isSafeUrl(href)) {
        return false;
      }
      return escapeHtml(text || href || "");
    },
    image({ href, text }) {
      if (isSafeUrl(href, true)) {
        return false;
      }
      return escapeHtml(text || "");
    }
  }
});

/**
 * Renders Markdown with inline ($...$) and block ($$...$$) LaTeX via KaTeX,
 * protecting code spans/blocks from math extraction and escaping raw HTML.
 */
export function renderMarkdownWithKatex(markdown: string): string {
  if (!markdown.trim()) {
    return "";
  }

  const codePlaceholders: Array<{ placeholder: string; raw: string }> = [];
  const mathTokens: MathToken[] = [];

  // 1. Protect fenced and inline code so `$` inside code isn't treated as LaTeX.
  let working = markdown.replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
    const placeholder = `QWERTYCODEBLOCK${codePlaceholders.length}END`;
    codePlaceholders.push({ placeholder, raw: match });
    return placeholder;
  });

  // 2. Extract display math ($$...$$) first, then inline math ($...$).
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_full, tex: string) => {
    const placeholder = `QWERTYMATHTOKEN${mathTokens.length}END`;
    mathTokens.push({ placeholder, tex: tex.trim(), displayMode: true });
    return placeholder;
  });

  working = working.replace(/(^|[^\\$])\$([^\n$]+?)\$/g, (full, prefix: string, tex: string) => {
    const trimmed = tex.trim();
    if (!trimmed) return full;
    const placeholder = `QWERTYMATHTOKEN${mathTokens.length}END`;
    mathTokens.push({ placeholder, tex: trimmed, displayMode: false });
    return `${prefix}${placeholder}`;
  });

  // 3. Restore code spans before Markdown parsing so marked formats them normally.
  for (const item of codePlaceholders) {
    working = working.replace(item.placeholder, () => item.raw);
  }

  let html = safeMarked.parse(working, { async: false });

  // 4. Replace math placeholders with KaTeX output.
  for (const token of mathTokens) {
    const rendered = katex.renderToString(token.tex, {
      displayMode: token.displayMode,
      throwOnError: false,
      strict: "ignore"
    });
    html = html.replace(token.placeholder, () => rendered);
  }

  return html;
}

/**
 * Serializes a LectureRecord into clean standalone Markdown (.md).
 */
export function lectureToMarkdown(lecture: LectureRecord): string {
  const lines: string[] = [
    `# ${lecture.videoTitle || "Untitled Lecture"}`,
    "",
    `Source: ${lecture.videoUrl}`,
    ""
  ];

  if (lecture.summary.trim()) {
    lines.push("## Summary", "", lecture.summary.trim(), "");
  }

  for (const section of lecture.sections) {
    lines.push(`## [${section.timestampLabel}] ${section.topic}`, "");

    if (section.notesMarkdown.trim()) {
      lines.push(section.notesMarkdown.trim(), "");
    }

    if (section.questions.length > 0) {
      lines.push("### Questions & Solutions", "");
      section.questions.forEach((item, index) => {
        lines.push(`**Q${index + 1}:** ${item.question}`);
        lines.push(`**Solution:** ${item.solution}`, "");
      });
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}
