import "katex/dist/katex.min.css";
import { BookOpen, Download, ExternalLink, Printer } from "lucide-react";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import { getLecture } from "../lib/db";
import { lectureToMarkdown, renderMarkdownWithKatex } from "../lib/markdown";
import type { LectureRecord } from "../types/qwerty";

function toSafeFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${slug || "qwerty-lecture-notes"}.md`;
}

function toSafeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed URLs.
  }
  return null;
}

function NotesApp() {
  const videoId = useMemo(
    () => new URLSearchParams(window.location.search).get("videoId")?.trim() ?? "",
    []
  );

  const [lecture, setLecture] = useState<LectureRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!videoId) {
      setLoading(false);
      return;
    }

    void (async () => {
      try {
        const record = await getLecture(videoId);
        if (!cancelled) {
          setLecture(record ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Failed to load lecture from storage."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [videoId]);

  useEffect(() => {
    if (lecture?.videoTitle) {
      document.title = `${lecture.videoTitle} — Qwerty Notes`;
    }
  }, [lecture]);

  const handleDownloadMarkdown = () => {
    if (!lecture) return;
    const md = lectureToMarkdown(lecture);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = toSafeFilename(lecture.videoTitle);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl p-8 text-sm text-qwerty-paperMuted">
        Loading lecture study guide...
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="mx-auto max-w-2xl p-10 text-center">
        <h1 className="text-xl font-bold text-qwerty-paperInk">Unable to Load Notes</h1>
        <p className="mt-2 text-sm text-qwerty-accentDeep">{loadError}</p>
      </main>
    );
  }

  if (!videoId || !lecture) {
    return (
      <main className="mx-auto max-w-2xl p-10 text-center">
        <h1 className="text-xl font-bold text-qwerty-paperInk">Lecture Not Found</h1>
        <p className="mt-2 text-sm text-qwerty-paperMuted">
          {videoId
            ? `No saved Qwerty notebook was found for video ID "${videoId}".`
            : "Missing videoId query parameter."}
        </p>
      </main>
    );
  }

  const safeVideoUrl = toSafeHttpUrl(lecture.videoUrl);

  return (
    <div className="qwerty-light min-h-screen bg-qwerty-paperBg text-qwerty-paperInk">
      <header className="no-print sticky top-0 z-20 border-b border-qwerty-paperBorder bg-qwerty-paperCard">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-qwerty-accent text-sm font-bold text-qwerty-text">
              Q
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-qwerty-paperInk">
                {lecture.videoTitle}
              </p>
              <p className="text-xs text-qwerty-paperMuted">
                {lecture.sections.length} sections
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border border-qwerty-paperBorder bg-qwerty-paperSoft px-3 py-1.5 text-xs font-semibold text-qwerty-paperInk transition hover:bg-qwerty-paperBorder"
            >
              <Download className="h-3.5 w-3.5" />
              Download Markdown (.md)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-qwerty-accent px-3.5 py-1.5 text-xs font-semibold text-qwerty-text transition hover:bg-qwerty-accentHover"
            >
              <Printer className="h-3.5 w-3.5" />
              Save as PDF
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-8">
        <section className="qwerty-print-section mb-8 rounded-2xl border border-qwerty-paperBorder bg-qwerty-paperCard p-6 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-qwerty-accentDeep">
            <BookOpen className="h-4 w-4" />
            Qwerty Study Guide
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-qwerty-paperInk">
            {lecture.videoTitle}
          </h1>
          {safeVideoUrl && (
            <a
              href={safeVideoUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-qwerty-accentDeep hover:underline"
            >
              {safeVideoUrl}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}

          {lecture.summary && (
            <div className="mt-4 rounded-xl border border-qwerty-paperBorder bg-qwerty-paperSoft p-4 text-sm leading-relaxed text-qwerty-paperInk">
              {lecture.summary}
            </div>
          )}
        </section>

        <div className="space-y-6">
          {lecture.sections.map((section) => (
            <section
              key={section.id}
              className="qwerty-print-section rounded-2xl border border-qwerty-paperBorder bg-qwerty-paperCard p-6 shadow-sm"
            >
              <div className="mb-4 flex flex-wrap items-center gap-2.5 border-b border-qwerty-paperBorder pb-3">
                <span className="rounded-md border border-qwerty-paperQaBorder bg-qwerty-paperQaBg px-2.5 py-1 font-mono text-xs font-semibold text-qwerty-paperGoldInk">
                  [{section.timestampLabel}]
                </span>
                <h2 className="text-lg font-bold text-qwerty-paperInk">
                  {section.topic}
                </h2>
              </div>

              {section.screenshotDataUrl && (
                <div className="mb-4 overflow-hidden rounded-xl border border-qwerty-paperBorder bg-qwerty-recessed">
                  <img
                    src={section.screenshotDataUrl}
                    alt={`${section.topic} (${section.timestampLabel})`}
                    className="max-h-[420px] w-full object-contain"
                  />
                </div>
              )}

              {section.notesMarkdown && (
                <div
                  className="qwerty-prose text-sm text-qwerty-paperInk"
                  dangerouslySetInnerHTML={{
                    __html: renderMarkdownWithKatex(section.notesMarkdown)
                  }}
                />
              )}

              {section.questions.length > 0 && (
                <div className="mt-5 rounded-xl border border-qwerty-paperQaBorder bg-qwerty-paperQaBg p-4">
                  <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-qwerty-paperGoldInk">
                    Questions &amp; Solutions
                  </h3>
                  <div className="space-y-3">
                    {section.questions.map((item, idx) => (
                      <div
                        key={`${section.id}-print-q-${idx}`}
                        className="rounded-lg border border-qwerty-paperQaBorder bg-qwerty-paperCard p-3 text-sm"
                      >
                        <div className="font-semibold text-qwerty-paperInk">
                          <span className="mr-1.5 text-qwerty-paperGoldInk">Q{idx + 1}:</span>
                          <span
                            className="qwerty-prose inline"
                            dangerouslySetInnerHTML={{
                              __html: renderMarkdownWithKatex(item.question)
                            }}
                          />
                        </div>
                        <div className="mt-2 border-t border-qwerty-paperBorder pt-2 text-qwerty-paperInk">
                          <span className="mr-1.5 font-semibold text-qwerty-paperSageInk">
                            Solution:
                          </span>
                          <div
                            className="qwerty-prose mt-1"
                            dangerouslySetInnerHTML={{
                              __html: renderMarkdownWithKatex(item.solution)
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <NotesApp />
    </StrictMode>
  );
}
