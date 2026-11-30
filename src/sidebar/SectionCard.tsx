import { ChevronDown, ChevronUp, Expand, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { renderMarkdownWithKatex } from "../lib/markdown";
import type { LectureSection } from "../types/qwerty";
import { EditorBlock } from "./EditorBlock";

interface SectionCardProps {
  section: LectureSection;
  onSeek: (seconds: number) => void;
  onChange: (updated: LectureSection) => void;
  onDelete: (sectionId: string) => void;
}

export function SectionCard({
  section,
  onSeek,
  onChange,
  onDelete
}: SectionCardProps) {
  const [showExpandedShot, setShowExpandedShot] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(true);

  const renderedQuestions = useMemo(
    () =>
      section.questions.map((item) => ({
        questionHtml: renderMarkdownWithKatex(item.question),
        solutionHtml: renderMarkdownWithKatex(item.solution)
      })),
    [section.questions]
  );

  return (
    <article className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 shadow-sm transition hover:border-slate-700">
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSeek(section.timestampSeconds)}
          title={`Seek video to ${section.timestampLabel}`}
          className="shrink-0 rounded-md bg-indigo-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-300 ring-1 ring-inset ring-indigo-500/40 transition hover:bg-indigo-500/35 hover:text-white"
        >
          [{section.timestampLabel}]
        </button>

        {section.isManualSnap && (
          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
            Snap
          </span>
        )}

        <input
          type="text"
          value={section.topic}
          onChange={(e) => onChange({ ...section, topic: e.target.value })}
          aria-label="Section topic"
          className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-sm font-semibold text-slate-100 focus:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />

        <button
          type="button"
          onClick={() => onDelete(section.id)}
          title="Delete section"
          aria-label="Delete section"
          className="shrink-0 rounded p-1 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {section.screenshotDataUrl && (
        <div className="group relative mb-2.5 overflow-hidden rounded-lg border border-slate-800 bg-black">
          <img
            src={section.screenshotDataUrl}
            alt={section.topic}
            onClick={() => setShowExpandedShot(true)}
            className="max-h-40 w-full cursor-pointer object-cover transition group-hover:opacity-90"
          />
          <button
            type="button"
            onClick={() => setShowExpandedShot(true)}
            title="Expand screenshot"
            className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-200 opacity-0 backdrop-blur transition group-hover:opacity-100"
          >
            <Expand className="h-3 w-3" />
            Zoom
          </button>
        </div>
      )}

      <EditorBlock
        value={section.notesMarkdown}
        onChange={(notesMarkdown) => onChange({ ...section, notesMarkdown })}
      />

      {renderedQuestions.length > 0 && (
        <div className="mt-2.5 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5">
          <button
            type="button"
            onClick={() => setQuestionsOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-amber-300"
          >
            <span>Q&amp;A / Solved Examples ({renderedQuestions.length})</span>
            {questionsOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {questionsOpen && (
            <div className="mt-2 space-y-2">
              {renderedQuestions.map((item, index) => (
                <div
                  key={`${section.id}-q-${index}`}
                  className="rounded-md border border-slate-800 bg-slate-950/60 p-2 text-xs"
                >
                  <div className="font-medium text-amber-200">
                    <span className="mr-1 font-semibold">Q{index + 1}:</span>
                    <span
                      className="qwerty-prose inline"
                      dangerouslySetInnerHTML={{ __html: item.questionHtml }}
                    />
                  </div>
                  <div className="mt-1 border-t border-slate-800/80 pt-1 text-slate-300">
                    <span className="mr-1 font-semibold text-emerald-300">
                      Solution:
                    </span>
                    <div
                      className="qwerty-prose mt-0.5"
                      dangerouslySetInnerHTML={{ __html: item.solutionHtml }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showExpandedShot && section.screenshotDataUrl && (
        <div
          onClick={() => setShowExpandedShot(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs text-slate-200">
              <span>
                [{section.timestampLabel}] {section.topic}
              </span>
              <button
                type="button"
                onClick={() => setShowExpandedShot(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={section.screenshotDataUrl}
              alt={section.topic}
              className="max-h-[80vh] w-auto object-contain"
            />
          </div>
        </div>
      )}
    </article>
  );
}
