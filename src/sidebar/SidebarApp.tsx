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

type AnalyzePortEvent =
  | { type: "PROGRESS"; msg: string; pct: number }
  | { type: "PARTIAL"; data: AnalyzedPayload }
  | { type: "PING" }
  | { type: "RESULT"; response: MessageResponse<AnalyzedPayload> };

async function analyzeVideoViaPort(
  message: Extract<ChromeMessage, { type: "ANALYZE_VIDEO" }>,
  onProgress: (msg: string, pct: number) => void,
  onPartial?: (data: AnalyzedPayload) => void
): Promise<MessageResponse<AnalyzedPayload>> {
  if (typeof chrome.runtime?.connect !== "function") {
    return sendRuntimeMessage<AnalyzedPayload>(message);
  }

  return new Promise<MessageResponse<AnalyzedPayload>>((resolve) => {
    let settled = false;
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connect({ name: "qwerty-analyze" });
    } catch {
      void sendRuntimeMessage<AnalyzedPayload>(message).then(resolve);
      return;
    }

    const finish = (response: MessageResponse<AnalyzedPayload>) => {
      if (settled) return;
      settled = true;
      try {
        port.disconnect();
      } catch {
        // Ignore already disconnected port.
      }
      resolve(response);
    };

    port.onMessage.addListener((event: AnalyzePortEvent) => {
      if (!event || typeof event.type !== "string") return;
      if (event.type === "PROGRESS") {
        onProgress(event.msg, event.pct);
      } else if (event.type === "PARTIAL") {
        onPartial?.(event.data);
      } else if (event.type === "RESULT") {
        finish(event.response);
      }
    });

    port.onDisconnect.addListener(() => {
      const runtimeErr = chrome.runtime?.lastError?.message;
      finish({
        ok: false,
        error:
          runtimeErr ||
          "Connection to Qwerty background service was interrupted. Please try again."
      });
    });

    try {
      port.postMessage(message);
    } catch (err) {
      finish({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Failed to start video analysis in background."
      });
    }
  });
}

function getPageTitle(): string {
  const h1 = document.querySelector<HTMLElement>(
    "h1.ytd-watch-metadata yt-formatted-string, #above-the-fold #title yt-formatted-string, h1.title yt-formatted-string"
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
  const generationRunIdRef = useRef(0);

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

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (areaName !== "local") return;
      const newKey = changes.apiKey?.newValue;
      if (typeof newKey === "string" && newKey.trim()) {
        setMissingApiKey(false);
      }
      const newOpen = changes.sidebarOpen?.newValue;
      if (typeof newOpen === "boolean") {
        setIsOpen(newOpen);
      }
    };

    try {
      chrome.storage?.onChanged?.addListener(handleStorageChange);
    } catch {
      // Ignore when chrome.storage.onChanged is unavailable.
    }

    return () => {
      cancelled = true;
      try {
        chrome.storage?.onChanged?.removeListener(handleStorageChange);
      } catch {
        // Ignore cleanup errors.
      }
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

    generationRunIdRef.current += 1;
    setIsGenerating(false);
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

    const runId = ++generationRunIdRef.current;
    setErrorMsg(null);
    setMissingApiKey(false);
    setIsGenerating(true);
    setProgress({ msg: "Analyzing YouTube lecture with Gemini...", pct: 12 });

    try {
      const videoUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;
      const videoDurationSeconds = capture.getVideoDurationSeconds?.() ?? undefined;
      const chapters = capture.getVideoChapters?.() ?? [];
      const res = await analyzeVideoViaPort(
        {
          type: "ANALYZE_VIDEO",
          videoUrl,
          videoTitle: getPageTitle(),
          videoDurationSeconds,
          chapters: chapters.length > 0 ? chapters : undefined
        },
        (msg, pct) => {
          if (activeVideoIdRef.current !== targetVideoId || generationRunIdRef.current !== runId) {
            return;
          }
          setProgress({ msg, pct: Math.min(24, Math.max(8, Math.round(pct))) });
        },
        (partial) => {
          if (activeVideoIdRef.current !== targetVideoId || generationRunIdRef.current !== runId) {
            return;
          }
          setLecture({
            videoId: targetVideoId,
            videoUrl,
            videoTitle: partial.videoTitle || getPageTitle(),
            summary: partial.summary,
            sections: [...partial.sections].sort(
              (a, b) => a.timestampSeconds - b.timestampSeconds
            ),
            updatedAt: Date.now()
          });
        }
      );

      if (activeVideoIdRef.current !== targetVideoId || generationRunIdRef.current !== runId) {
        return;
      }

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
          if (activeVideoIdRef.current !== targetVideoId || generationRunIdRef.current !== runId) {
            return;
          }
          const scaled = 25 + Math.round(pct * 0.7);
          setProgress({ msg, pct: scaled });
        }
      );

      if (activeVideoIdRef.current !== targetVideoId || generationRunIdRef.current !== runId) {
        return;
      }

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
      if (activeVideoIdRef.current === targetVideoId && generationRunIdRef.current === runId) {
        setProgress(null);
      }
    } catch (err) {
      if (activeVideoIdRef.current === targetVideoId && generationRunIdRef.current === runId) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to generate lecture notes."
        );
      }
    } finally {
      if (generationRunIdRef.current === runId) {
        setIsGenerating(false);
        setProgress(null);
      }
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

  const handleRetakeScreenshot = async (sectionId: string) => {
    const targetVideoId = activeVideoIdRef.current;
    if (!targetVideoId || !lectureRef.current || isGeneratingRef.current) return;

    try {
      const frame = await capture.captureCurrentFrame();
      if (activeVideoIdRef.current !== targetVideoId || !lectureRef.current) return;

      const nextLecture: LectureRecord = {
        ...lectureRef.current,
        sections: lectureRef.current.sections.map((s) =>
          s.id === sectionId
            ? {
                ...s,
                screenshotDataUrl: frame.dataUrl,
                timestampSeconds: frame.timestampSeconds,
                timestampLabel: frame.timestampLabel
              }
            : s
        ),
        updatedAt: Date.now()
      };
      setLecture(nextLecture);
      await persistLecture(nextLecture);
    } catch (err) {
      if (activeVideoIdRef.current === targetVideoId) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to update section screenshot."
        );
      }
    }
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
          title="Open Qwerty Notes"
          aria-label="Open Qwerty Notes"
          className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-qwerty-borderStrong bg-qwerty-accent text-qwerty-text shadow-xl transition hover:scale-105 hover:bg-qwerty-accentHover"
        >
          <BookOpen className="h-5 w-5" />
          {lecture && lecture.sections.length > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-qwerty-bg bg-qwerty-gold px-1 text-[10px] font-bold text-qwerty-recessed">
              {lecture.sections.length}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <aside className="fixed bottom-3 right-3 top-3 flex w-[400px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-qwerty-border bg-qwerty-bg text-qwerty-text shadow-2xl">
      <header className="border-b border-qwerty-border bg-qwerty-surface px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-qwerty-accent text-xs font-bold text-qwerty-text">
              Q
            </div>
            <div>
              <h1 className="text-sm font-bold leading-tight text-qwerty-text">
                Qwerty Notes
              </h1>
              <p className="text-[11px] text-qwerty-muted">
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
              className="inline-flex items-center gap-1 rounded-lg border border-qwerty-borderStrong bg-qwerty-recessed px-2.5 py-1.5 text-[11px] font-medium text-qwerty-text transition hover:bg-qwerty-border disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FileDown className="h-3.5 w-3.5 text-qwerty-gold" />
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => updateSidebarOpen(false)}
              title="Minimize sidebar"
              aria-label="Minimize sidebar"
              className="rounded-lg p-1.5 text-qwerty-muted transition hover:bg-qwerty-border hover:text-qwerty-text"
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
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-qwerty-accent px-3 py-2 text-xs font-semibold text-qwerty-text transition hover:bg-qwerty-accentHover disabled:cursor-not-allowed disabled:opacity-60"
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
            className="inline-flex items-center gap-1 rounded-lg border border-qwerty-borderStrong bg-qwerty-recessed px-2.5 py-2 text-xs font-medium text-qwerty-text transition hover:bg-qwerty-border disabled:opacity-50"
          >
            <Camera className="h-3.5 w-3.5 text-qwerty-sage" />
            Snap (Alt+S)
          </button>
        </div>

        {progress && (
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-qwerty-gold">
              <span className="truncate">{progress.msg}</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-qwerty-recessed">
              <div
                className="h-full bg-qwerty-accent transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, progress.pct))}%` }}
              />
            </div>
          </div>
        )}
      </header>

      <div className="qwerty-scroll flex-1 space-y-3 overflow-y-auto p-3">
        {missingApiKey && (
          <div className="rounded-xl border border-qwerty-goldBorder bg-qwerty-warnSurface p-3 text-xs text-qwerty-text">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-qwerty-gold" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-qwerty-gold">
                  Gemini API key required
                </p>
                <p className="mt-1 leading-relaxed text-qwerty-muted">
                  Click the <strong>Qwerty</strong> icon in your Chrome toolbar,
                  paste your Google AI Studio Gemini API key, save settings, and
                  click Auto-Generate again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMissingApiKey(false)}
                aria-label="Dismiss API key prompt"
                className="shrink-0 rounded p-0.5 text-qwerty-gold hover:bg-qwerty-goldSurface hover:text-qwerty-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-start justify-between gap-2 rounded-xl border border-qwerty-dangerBorder bg-qwerty-dangerSurface p-3 text-xs text-qwerty-danger">
            <span className="min-w-0 flex-1">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="shrink-0 rounded p-0.5 text-qwerty-danger hover:bg-qwerty-dangerBorder hover:text-qwerty-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {isLoading && (
          <div className="flex items-center justify-center py-8 text-xs text-qwerty-muted">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-qwerty-accent" />
            Loading saved lecture notes...
          </div>
        )}

        {!isLoading && lecture && (
          <>
            <div className="rounded-xl border border-qwerty-border bg-qwerty-surface p-3">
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
                className="w-full rounded bg-transparent text-sm font-bold text-qwerty-text focus:bg-qwerty-recessed focus:px-1.5 focus:outline-none focus:ring-1 focus:ring-qwerty-accent"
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
                className="mt-1.5 w-full resize-none rounded bg-transparent text-xs leading-relaxed text-qwerty-muted placeholder-qwerty-subtle focus:bg-qwerty-recessed focus:p-1.5 focus:outline-none focus:ring-1 focus:ring-qwerty-accent"
              />
            </div>

            {lecture.sections.map((section) => (
              <SectionCard
                key={section.id}
                section={section}
                onSeek={capture.seekVideoTo}
                onChange={handleSectionChange}
                onDelete={handleSectionDelete}
                onRetakeScreenshot={(id) => void handleRetakeScreenshot(id)}
              />
            ))}
          </>
        )}

        {!isLoading && !lecture && !isGenerating && (
          <div className="rounded-xl border border-dashed border-qwerty-borderStrong bg-qwerty-surface p-6 text-center text-xs text-qwerty-muted">
            <p className="font-medium text-qwerty-text">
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
