import { Camera, ChevronDown, ChevronUp, Expand, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { renderMarkdownWithKatex } from "../lib/markdown";
import type { LectureSection } from "../types/qwerty";
import { EditorBlock } from "./EditorBlock";

interface SectionCardProps {
  section: LectureSection;
  onSeek: (seconds: number) => void;
  onChange: (updated: LectureSection) => void;
  onDelete: (sectionId: string) => void;
  onRetakeScreenshot?: (sectionId: string) => void;
}

export function SectionCard({
  section,
  onSeek,
  onChange,
  onDelete,
  onRetakeScreenshot
}: SectionCardProps) {
  const [showExpandedShot, setShowExpandedShot] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(true);

  useEffect(() => {
    if (!showExpandedShot) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setShowExpandedShot(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [showExpandedShot]);

  const renderedQuestions = useMemo(
    () =>
      section.questions.map((item) => ({
        questionHtml: renderMarkdownWithKatex(item.question),
        solutionHtml: renderMarkdownWithKatex(item.solution)
      })),
    [section.questions]
  );

  return (
    <article className="rounded-xl border border-qwerty-border bg-qwerty-surface p-3 shadow-sm transition hover:border-qwerty-borderStrong">
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSeek(section.timestampSeconds)}
          title={`Seek video to ${section.timestampLabel}`}
          className="shrink-0 rounded-md border border-qwerty-goldBorder bg-qwerty-goldSurface px-2 py-0.5 font-mono text-[11px] font-semibold text-qwerty-gold transition hover:border-qwerty-gold hover:bg-qwerty-border"
        >
          [{section.timestampLabel}]
        </button>

        {section.isManualSnap && (
          <span className="shrink-0 rounded border border-qwerty-sage bg-qwerty-sageSurface px-1.5 py-0.5 text-[10px] font-semibold text-qwerty-sage">
            Snap
          </span>
        )}

        <input
          type="text"
          value={section.topic}
          onChange={(e) => onChange({ ...section, topic: e.target.value })}
          aria-label="Section topic"
          className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-sm font-semibold text-qwerty-text focus:bg-qwerty-recessed focus:outline-none focus:ring-1 focus:ring-qwerty-accent"
        />

        <button
          type="button"
          onClick={() => onDelete(section.id)}
          title="Delete section"
          aria-label="Delete section"
          className="shrink-0 rounded p-1 text-qwerty-muted transition hover:bg-qwerty-dangerSurface hover:text-qwerty-danger"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {section.screenshotDataUrl && (
        <div className="group relative mb-2.5 overflow-hidden rounded-lg border border-qwerty-border bg-qwerty-recessed">
          <img
            src={section.screenshotDataUrl}
            alt={section.topic}
            onClick={() => setShowExpandedShot(true)}
            className="max-h-52 w-full cursor-pointer object-contain transition group-hover:opacity-90"
          />
          <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
            {onRetakeScreenshot && (
              <button
                type="button"
                onClick={() => onRetakeScreenshot(section.id)}
                title="Replace screenshot with current video frame"
                className="inline-flex items-center gap-1 rounded border border-qwerty-borderStrong bg-qwerty-surface px-1.5 py-0.5 text-[10px] text-qwerty-text hover:bg-qwerty-border"
              >
                <Camera className="h-3 w-3 text-qwerty-sage" />
                Update SS
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowExpandedShot(true)}
              title="Expand screenshot"
              className="inline-flex items-center gap-1 rounded border border-qwerty-borderStrong bg-qwerty-surface px-1.5 py-0.5 text-[10px] text-qwerty-text hover:bg-qwerty-border"
            >
              <Expand className="h-3 w-3" />
              Zoom
            </button>
          </div>
        </div>
      )}

      <EditorBlock
        value={section.notesMarkdown}
        onChange={(notesMarkdown) => onChange({ ...section, notesMarkdown })}
      />

      {renderedQuestions.length > 0 && (
        <div className="mt-2.5 rounded-lg border border-qwerty-goldBorder bg-qwerty-recessed p-2.5">
          <button
            type="button"
            onClick={() => setQuestionsOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wide text-qwerty-gold"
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
                  className="rounded-md border border-qwerty-border bg-qwerty-surface p-2 text-xs"
                >
                  <div className="font-medium text-qwerty-gold">
                    <span className="mr-1 font-semibold">Q{index + 1}:</span>
                    <span
                      className="qwerty-prose inline text-qwerty-text"
                      dangerouslySetInnerHTML={{ __html: item.questionHtml }}
                    />
                  </div>
                  <div className="mt-1 border-t border-qwerty-border pt-1 text-qwerty-muted">
                    <span className="mr-1 font-semibold text-qwerty-sage">
                      Solution:
                    </span>
                    <div
                      className="qwerty-prose mt-0.5 text-qwerty-text"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-qwerty-recessed/90 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90vh] max-w-[90vw] overflow-hidden rounded-xl border border-qwerty-borderStrong bg-qwerty-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-qwerty-border px-3 py-2 text-xs text-qwerty-text">
              <span>
                [{section.timestampLabel}] {section.topic}
              </span>
              <button
                type="button"
                onClick={() => setShowExpandedShot(false)}
                className="rounded p-1 text-qwerty-muted hover:bg-qwerty-border hover:text-qwerty-text"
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
