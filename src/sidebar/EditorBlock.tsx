import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Code2, Eye, Italic, List, Pencil } from "lucide-react";
import { common, createLowlight } from "lowlight";
import { Marked } from "marked";
import { useEffect, useMemo, useState } from "react";
import { renderMarkdownWithKatex } from "../lib/markdown";

const lowlight = createLowlight(common);
const plainMarked = new Marked({ gfm: true, breaks: true });

interface EditorBlockProps {
  value: string;
  onChange: (nextMarkdown: string) => void;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Converts Markdown into TipTap HTML while shielding `$...$` and `$$...$$`
 * LaTeX blocks so underscores/asterisks inside equations are not turned into
 * italics before the user edits in Rich mode.
 */
function markdownToRichHtml(markdown: string): string {
  if (!markdown) return "";

  const codeSpans: Array<{ placeholder: string; raw: string }> = [];
  const mathTokens: Array<{ placeholder: string; raw: string }> = [];

  let working = markdown.replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
    const placeholder = `QWERTYRICHCODE${codeSpans.length}END`;
    codeSpans.push({ placeholder, raw: match });
    return placeholder;
  });

  working = working.replace(/\$\$[\s\S]+?\$\$/g, (match) => {
    const placeholder = `QWERTYRICHMATH${mathTokens.length}END`;
    mathTokens.push({ placeholder, raw: match });
    return placeholder;
  });

  working = working.replace(/(^|[^\\$])(\$[^\n$]+?\$)/g, (full, prefix: string, math: string) => {
    if (!math.slice(1, -1).trim()) return full;
    const placeholder = `QWERTYRICHMATH${mathTokens.length}END`;
    mathTokens.push({ placeholder, raw: math });
    return `${prefix}${placeholder}`;
  });

  for (const item of codeSpans) {
    working = working.replace(item.placeholder, () => item.raw);
  }

  let html = plainMarked.parse(working, { async: false });

  for (const token of mathTokens) {
    const safeRaw = escapeHtmlText(token.raw).replace(/\n/g, "<br />");
    html = html.replace(token.placeholder, () => safeRaw);
  }

  return html;
}

function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");

  function walk(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent ?? "";
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = Array.from(el.childNodes).map(walk).join("");

    switch (tag) {
      case "h1":
        return `# ${inner.trim()}\n\n`;
      case "h2":
        return `## ${inner.trim()}\n\n`;
      case "h3":
        return `### ${inner.trim()}\n\n`;
      case "strong":
      case "b":
        return `**${inner}**`;
      case "em":
      case "i":
        return `*${inner}*`;
      case "code":
        if (el.parentElement?.tagName.toLowerCase() === "pre") {
          return inner;
        }
        return `\`${inner}\``;
      case "pre": {
        const codeEl = el.querySelector("code");
        const langClass = codeEl?.className.match(/language-([\w-]+)/)?.[1] ?? "";
        const codeText = (codeEl?.textContent ?? inner).replace(/\n$/, "");
        return `\`\`\`${langClass}\n${codeText}\n\`\`\`\n\n`;
      }
      case "blockquote":
        return (
          inner
            .trim()
            .split("\n")
            .map((line) => `> ${line}`)
            .join("\n") + "\n\n"
        );
      case "ul":
        return (
          Array.from(el.children)
            .map((li) => `- ${walk(li).trim()}`)
            .join("\n") + "\n\n"
        );
      case "ol":
        return (
          Array.from(el.children)
            .map((li, idx) => `${idx + 1}. ${walk(li).trim()}`)
            .join("\n") + "\n\n"
        );
      case "li":
        return inner;
      case "br":
        return "\n";
      case "hr":
        return "---\n\n";
      case "a": {
        const href = el.getAttribute("href") ?? "";
        return href ? `[${inner}](${href})` : inner;
      }
      case "p":
        return `${inner.trim()}\n\n`;
      default:
        return inner;
    }
  }

  return walk(doc.body)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function EditorBlock({ value, onChange }: EditorBlockProps) {
  const [mode, setMode] = useState<"preview" | "rich" | "markdown">("preview");

  const renderedHtml = useMemo(() => renderMarkdownWithKatex(value), [value]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false
      }),
      CodeBlockLowlight.configure({
        lowlight
      })
    ],
    content: markdownToRichHtml(value),
    editorProps: {
      attributes: {
        class:
          "qwerty-prose text-xs text-qwerty-text bg-qwerty-recessed border border-qwerty-borderStrong rounded-md p-2.5 focus:border-qwerty-accent"
      }
    },
    onUpdate: ({ editor: instance }) => {
      onChange(htmlToMarkdown(instance.getHTML()));
    }
  });

  useEffect(() => {
    if (!editor || mode === "rich") return;
    const nextHtml = markdownToRichHtml(value);
    if (editor.getHTML() !== nextHtml) {
      editor.commands.setContent(nextHtml, { emitUpdate: false });
    }
  }, [editor, mode, value]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-qwerty-border bg-qwerty-recessed p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("preview")}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
              mode === "preview"
                ? "bg-qwerty-accent text-qwerty-text"
                : "text-qwerty-muted hover:text-qwerty-text"
            }`}
          >
            <Eye className="h-3 w-3" />
            Preview
          </button>
          <button
            type="button"
            onClick={() => setMode("rich")}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
              mode === "rich"
                ? "bg-qwerty-accent text-qwerty-text"
                : "text-qwerty-muted hover:text-qwerty-text"
            }`}
          >
            <Pencil className="h-3 w-3" />
            Rich
          </button>
          <button
            type="button"
            onClick={() => setMode("markdown")}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition ${
              mode === "markdown"
                ? "bg-qwerty-accent text-qwerty-text"
                : "text-qwerty-muted hover:text-qwerty-text"
            }`}
          >
            <Code2 className="h-3 w-3" />
            Markdown
          </button>
        </div>

        {mode === "rich" && editor && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              title="Bold"
              onClick={() => editor.chain().focus().toggleBold().run()}
              className={`rounded p-1 text-qwerty-muted hover:bg-qwerty-border ${
                editor.isActive("bold") ? "bg-qwerty-border text-qwerty-text" : ""
              }`}
            >
              <Bold className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Italic"
              onClick={() => editor.chain().focus().toggleItalic().run()}
              className={`rounded p-1 text-qwerty-muted hover:bg-qwerty-border ${
                editor.isActive("italic") ? "bg-qwerty-border text-qwerty-text" : ""
              }`}
            >
              <Italic className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Bullet List"
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              className={`rounded p-1 text-qwerty-muted hover:bg-qwerty-border ${
                editor.isActive("bulletList") ? "bg-qwerty-border text-qwerty-text" : ""
              }`}
            >
              <List className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Code Block"
              onClick={() => editor.chain().focus().toggleCodeBlock().run()}
              className={`rounded p-1 text-qwerty-muted hover:bg-qwerty-border ${
                editor.isActive("codeBlock") ? "bg-qwerty-border text-qwerty-text" : ""
              }`}
            >
              <Code2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {mode === "preview" && (
        <div
          onDoubleClick={() => setMode("rich")}
          title="Double-click to edit"
          className="qwerty-prose cursor-text rounded-md border border-qwerty-border bg-qwerty-recessed p-2.5 text-xs text-qwerty-text"
          dangerouslySetInnerHTML={{
            __html:
              renderedHtml ||
              '<p class="text-qwerty-subtle italic">No notes yet. Click Rich or Markdown to write.</p>'
          }}
        />
      )}

      {mode === "rich" && <EditorContent editor={editor} />}

      {mode === "markdown" && (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={5}
          placeholder="Write Markdown notes and LaTeX ($...$ or $$...$$)..."
          className="w-full rounded-md border border-qwerty-borderStrong bg-qwerty-recessed p-2.5 font-mono text-xs text-qwerty-text placeholder-qwerty-subtle focus:border-qwerty-accent focus:outline-none"
        />
      )}
    </div>
  );
}
