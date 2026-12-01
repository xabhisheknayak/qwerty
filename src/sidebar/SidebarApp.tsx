import {
  AlertTriangle,
  BookOpen,
  Camera,
  FileDown,
  Loader2,
  Minimize2,
  Sparkles,
  X
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CaptureBridge,
  ChromeMessage,
  LectureRecord,
  LectureSection,
  MessageResponse
} from "../types/qwerty";
import { SectionCard } from "./SectionCard";

interface SidebarAppProps {
  capture: CaptureBridge;
  videoId?: string | null;
}

type AnalyzedPayload = Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">;

async function sendRuntimeMessage<T>(
  message: ChromeMessage
): Promise<MessageResponse<T>> {
  return chrome.runtime.sendMessage(message) as Promise<MessageResponse<T>>;
}

function getPageTitle(): string {
  const h1 = document.querySelector<HTMLElement>(
    "h1.ytd-watch-metadata yt-formatted-string, h1.title yt-formatted-string"
  );
  const raw = h1?.textContent?.trim() || document.title.replace(/ - YouTube$/, "").trim();
  return raw || "YouTube Lecture";
}

function createManualId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `snap-${Date.now()}`;
}

export function SidebarApp({ capture, videoId: propVideoId }: SidebarAppProps) {
  const activeVideoId = propVideoId ?? capture.getVideoId();

  const [isOpen, setIsOpen] = useState(true);
  const [lecture, setLecture] = useState<LectureRecord | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(
    null
  );
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missingApiKey, setMissingApiKey] = useState(false);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lectureRef = useRef<LectureRecord | null>(null);
  lectureRef.current = lecture;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const isGeneratingRef = useRef(isGenerating);
  isGeneratingRef.current = isGenerating;
  const activeVideoIdRef = useRef<string | null>(activeVideoId);
  activeVideoIdRef.current = activeVideoId;

  const updateSidebarOpen = useCallback((nextOpen: boolean) => {
    setIsOpen(nextOpen);
    try {
      void chrome.storage?.local?.set({ sidebarOpen: nextOpen });
    } catch {
      // Ignore storage write errors in non-extension test environments.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    try {
      void chrome.storage?.local
        ?.get({ sidebarOpen: true })
        .then((stored) => {
          if (!cancelled && typeof stored?.sidebarOpen === "boolean") {
            setIsOpen(stored.sidebarOpen);
          }
        })
        .catch(() => {
          // Ignore storage read errors.
        });
    } catch {
      // Ignore when chrome.storage is unavailable.
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const persistLecture = useCallback(async (record: LectureRecord) => {
    const targetVideoId = record.videoId;
    if (activeVideoIdRef.current === targetVideoId) {
      setStatusNote("Saving...");
    }
    try {
      const res = await sendRuntimeMessage<LectureRecord>({
        type: "SAVE_LECTURE",
        lecture: record
      });
      if (activeVideoIdRef.current !== targetVideoId) return;
      if (res.ok) {
        setStatusNote("Saved");
      } else {
        setErrorMsg(res.error);
        setStatusNote(null);
      }
    } catch (err) {
      if (activeVideoIdRef.current !== targetVideoId) return;
      setErrorMsg(err instanceof Error ? err.message : "Failed to save lecture.");
      setStatusNote(null);
    }
  }, []);

  const scheduleAutosave = useCallback(
    (nextLecture: LectureRecord) => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      setStatusNote("Unsaved changes...");
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void persistLecture({ ...nextLecture, updatedAt: Date.now() });
      }, 600);
    },
    [persistLecture]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  // Load persisted lecture when videoId changes.
  useEffect(() => {
    let cancelled = false;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      if (lectureRef.current) {
        void persistLecture({ ...lectureRef.current, updatedAt: Date.now() });
      }
    }

    setErrorMsg(null);
    setMissingApiKey(false);
    setProgress(null);
    setStatusNote(null);

    if (!activeVideoId) {
      setLecture(null);
      return;
    }

    setIsLoading(true);
    void (async () => {
      try {
        const res = await sendRuntimeMessage<LectureRecord | null>({
          type: "GET_LECTURE",
          videoId: activeVideoId
        });
        if (cancelled) return;
        if (res.ok) {
          setLecture(res.data);
        } else {
          setLecture(null);
          setErrorMsg(res.error);
        }
      } catch {
        if (!cancelled) {
          setLecture(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeVideoId, persistLecture]);

  const handleManualSnap = useCallback(async () => {
    const targetVideoId = activeVideoIdRef.current;
    if (!targetVideoId || isGeneratingRef.current) return;
    setErrorMsg(null);
    updateSidebarOpen(true);

    try {
      const frame = await capture.captureCurrentFrame();
      if (activeVideoIdRef.current !== targetVideoId) return;

      const newSection: LectureSection = {
        id: createManualId(),
        timestampSeconds: frame.timestampSeconds,
        timestampLabel: frame.timestampLabel,
        topic: `Manual Snap (${frame.timestampLabel})`,
        notesMarkdown: "",
        questions: [],
        screenshotDataUrl: frame.dataUrl,
        isManualSnap: true
      };

      const base: LectureRecord =
        lectureRef.current && lectureRef.current.videoId === targetVideoId
          ? lectureRef.current
          : {
              videoId: targetVideoId,
              videoUrl: `https://www.youtube.com/watch?v=${targetVideoId}`,
              videoTitle: getPageTitle(),
              summary: "",
              sections: [],
              updatedAt: Date.now()
            };

      const updated: LectureRecord = {
        ...base,
        sections: [...base.sections, newSection].sort(
          (a, b) => a.timestampSeconds - b.timestampSeconds
        ),
        updatedAt: Date.now()
      };

      setLecture(updated);
      await persistLecture(updated);
    } catch (err) {
      if (activeVideoIdRef.current === targetVideoId) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to capture video frame."
        );
      }
    }
  }, [capture, persistLecture, updateSidebarOpen]);

  // Listen for background MANUAL_SNAP and popup TOGGLE_SIDEBAR messages.
  useEffect(() => {
    const listener = (
      message: ChromeMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: MessageResponse<{ open: boolean }>) => void
    ) => {
      if (message?.type === "MANUAL_SNAP") {
        void handleManualSnap();
        sendResponse({ ok: true, data: { open: true } });
        return false;
      }

      if (message?.type === "TOGGLE_SIDEBAR") {
        const next =
          typeof message.open === "boolean" ? message.open : !isOpenRef.current;
        updateSidebarOpen(next);
        sendResponse({ ok: true, data: { open: next } });
        return false;
      }

      return false;
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, [handleManualSnap, updateSidebarOpen]);

  const handleAutoGenerate = async () => {
    const targetVideoId = activeVideoIdRef.current;
    if (!targetVideoId || isGenerating) return;

    setErrorMsg(null);
    setMissingApiKey(false);
    setIsGenerating(true);
    setProgress({ msg: "Analyzing YouTube lecture with Gemini...", pct: 12 });

    try {
      const videoUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;
      const res = await sendRuntimeMessage<AnalyzedPayload>({
        type: "ANALYZE_VIDEO",
        videoUrl,
        videoTitle: getPageTitle()
      });

      if (activeVideoIdRef.current !== targetVideoId) return;

      if (!res.ok) {
        if (res.error.includes("MISSING_API_KEY")) {
          setMissingApiKey(true);
        } else {
          setErrorMsg(res.error);
        }
        return;
      }

      const analyzed = res.data;
      setProgress({ msg: "Capturing slide screenshots...", pct: 25 });

      const capturedSections = await capture.captureAllSections(
        analyzed.sections,
        (msg, pct) => {
          if (activeVideoIdRef.current !== targetVideoId) return;
          const scaled = 25 + Math.round(pct * 0.7);
          setProgress({ msg, pct: scaled });
        }
      );

      if (activeVideoIdRef.current !== targetVideoId) return;

      const existingManualSnaps =
        lectureRef.current && lectureRef.current.videoId === targetVideoId
          ? lectureRef.current.sections.filter((s) => s.isManualSnap)
          : [];

      const nextRecord: LectureRecord = {
        videoId: targetVideoId,
        videoUrl,
        videoTitle: analyzed.videoTitle || getPageTitle(),
        summary: analyzed.summary,
        sections: [...capturedSections, ...existingManualSnaps].sort(
          (a, b) => a.timestampSeconds - b.timestampSeconds
        ),
        updatedAt: Date.now()
      };

      setProgress({ msg: "Saving lecture notebook...", pct: 98 });
      setLecture(nextRecord);
      await persistLecture(nextRecord);
      if (activeVideoIdRef.current === targetVideoId) {
        setProgress(null);
      }
    } catch (err) {
      if (activeVideoIdRef.current === targetVideoId) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to generate lecture notes."
        );
      }
    } finally {
      setIsGenerating(false);
      setProgress(null);
    }
  };

  const handleExportPdf = async () => {
    if (!activeVideoId) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (lectureRef.current) {
      await persistLecture({ ...lectureRef.current, updatedAt: Date.now() });
    }
    const res = await sendRuntimeMessage<{ url: string }>({
      type: "OPEN_PDF_EXPORT",
      videoId: activeVideoId
    });
    if (!res.ok) {
      setErrorMsg(res.error);
    }
  };

  const handleSectionChange = (updatedSection: LectureSection) => {
    if (!lecture) return;
    const nextLecture: LectureRecord = {
      ...lecture,
      sections: lecture.sections.map((s) =>
        s.id === updatedSection.id ? updatedSection : s
      ),
      updatedAt: Date.now()
    };
    setLecture(nextLecture);
    scheduleAutosave(nextLecture);
  };

  const handleSectionDelete = (sectionId: string) => {
    if (!lecture) return;
    const nextLecture: LectureRecord = {
      ...lecture,
      sections: lecture.sections.filter((s) => s.id !== sectionId),
      updatedAt: Date.now()
    };
    setLecture(nextLecture);
    scheduleAutosave(nextLecture);
  };

  if (!activeVideoId) {
    return null;
  }

  if (!isOpen) {
    return (
      <div className="fixed bottom-5 right-5 z-50">
        <button
          type="button"
          onClick={() => updateSidebarOpen(true)}
          className="inline-flex items-center gap-2 rounded-full border border-indigo-400/40 bg-slate-950/95 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur transition hover:scale-105 hover:border-indigo-400"
        >
          <BookOpen className="h-4 w-4 text-indigo-400" />
          <span>Qwerty</span>
          {lecture && lecture.sections.length > 0 && (
            <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px]">
              {lecture.sections.length}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <aside className="fixed bottom-3 right-3 top-3 flex w-[400px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/95 text-slate-100 shadow-2xl backdrop-blur-md">
      <header className="border-b border-slate-800 bg-slate-900/90 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              Q
            </div>
            <div>
              <h1 className="text-sm font-bold leading-tight text-white">
                Qwerty Notes
              </h1>
              <p className="text-[11px] text-slate-400">
                {statusNote ?? (lecture ? `${lecture.sections.length} sections` : "Ready")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={!lecture || lecture.sections.length === 0}
              title="Export PDF / Markdown"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FileDown className="h-3.5 w-3.5" />
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => updateSidebarOpen(false)}
              title="Minimize sidebar"
              aria-label="Minimize sidebar"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <Minimize2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleAutoGenerate()}
            disabled={isGenerating}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isGenerating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {isGenerating ? "Generating..." : "Auto-Generate AI Notes"}
          </button>

          <button
            type="button"
            onClick={() => void handleManualSnap()}
            disabled={isGenerating}
            title="Capture screenshot at current timestamp (Alt+S)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            <Camera className="h-3.5 w-3.5 text-emerald-400" />
            Snap (Alt+S)
          </button>
        </div>

        {progress && (
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-indigo-300">
              <span className="truncate">{progress.msg}</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, progress.pct))}%` }}
              />
            </div>
          </div>
        )}
      </header>

      <div className="qwerty-scroll flex-1 space-y-3 overflow-y-auto p-3">
        {missingApiKey && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-amber-100">
                  Gemini API key required
                </p>
                <p className="mt-1 leading-relaxed text-amber-200/90">
                  Click the <strong>Qwerty</strong> icon in your Chrome toolbar,
                  paste your Google AI Studio Gemini API key, save settings, and
                  click Auto-Generate again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMissingApiKey(false)}
                aria-label="Dismiss API key prompt"
                className="shrink-0 rounded p-0.5 text-amber-300/80 hover:bg-amber-500/20 hover:text-amber-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            <span className="min-w-0 flex-1">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="shrink-0 rounded p-0.5 text-rose-300/80 hover:bg-rose-500/20 hover:text-rose-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {isLoading && (
          <div className="flex items-center justify-center py-8 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading saved lecture notes...
          </div>
        )}

        {!isLoading && lecture && (
          <>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <input
                type="text"
                value={lecture.videoTitle}
                onChange={(e) => {
                  const next = {
                    ...lecture,
                    videoTitle: e.target.value,
                    updatedAt: Date.now()
                  };
                  setLecture(next);
                  scheduleAutosave(next);
                }}
                aria-label="Lecture title"
                className="w-full rounded bg-transparent text-sm font-bold text-white focus:bg-slate-800 focus:px-1.5 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <textarea
                value={lecture.summary}
                onChange={(e) => {
                  const next = {
                    ...lecture,
                    summary: e.target.value,
                    updatedAt: Date.now()
                  };
                  setLecture(next);
                  scheduleAutosave(next);
                }}
                rows={2}
                placeholder="Add a lecture summary..."
                aria-label="Lecture summary"
                className="mt-1.5 w-full resize-none rounded bg-transparent text-xs leading-relaxed text-slate-300 placeholder-slate-500 focus:bg-slate-800 focus:p-1.5 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            {lecture.sections.map((section) => (
              <SectionCard
                key={section.id}
                section={section}
                onSeek={capture.seekVideoTo}
                onChange={handleSectionChange}
                onDelete={handleSectionDelete}
              />
            ))}
          </>
        )}

        {!isLoading && !lecture && !isGenerating && (
          <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            <p className="font-medium text-slate-200">
              No notes captured for this lecture yet
            </p>
            <p className="mt-1.5 leading-relaxed">
              Click <strong>Auto-Generate AI Notes</strong> to extract every slide,
              equation, and solved example—or press <strong>Alt+S</strong> anytime
              to snap a frame manually.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
