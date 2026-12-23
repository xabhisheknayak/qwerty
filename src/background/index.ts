import { deleteLecture, getLecture, listLectures, saveLecture } from "../lib/db";
import { analyzeLectureVideo } from "../lib/gemini";
import {
  DEFAULT_MODEL,
  type ChromeMessage,
  type MessageResponse,
  type QwertySettings
} from "../types/qwerty";

async function readSettings(): Promise<QwertySettings> {
  const stored = await chrome.storage.local.get({
    apiKey: "",
    model: DEFAULT_MODEL,
    sidebarOpen: true
  });

  const rawModel =
    typeof stored.model === "string" && stored.model.trim()
      ? stored.model.trim().replace(/^models\//i, "").replace(/^gemini-4-argon$/i, "gemini-4-carbon")
      : DEFAULT_MODEL;

  return {
    apiKey: typeof stored.apiKey === "string" ? stored.apiKey : "",
    model: rawModel || DEFAULT_MODEL,
    sidebarOpen: typeof stored.sidebarOpen === "boolean" ? stored.sidebarOpen : true
  };
}

type AnalyzeMessage = Extract<ChromeMessage, { type: "ANALYZE_VIDEO" }>;

type AnalyzePortEvent =
  | { type: "PROGRESS"; msg: string; pct: number }
  | { type: "PARTIAL"; data: unknown }
  | { type: "PING" }
  | { type: "RESULT"; response: MessageResponse<unknown> };

async function runAnalyzeVideo(
  message: AnalyzeMessage,
  onProgress?: (msg: string, pct: number) => void,
  signal?: AbortSignal,
  onPartial?: (data: unknown) => void
): Promise<MessageResponse<unknown>> {
  const settings = await readSettings();
  const analyzed = await analyzeLectureVideo(
    message.videoUrl,
    settings.apiKey,
    settings.model,
    {
      videoDurationSeconds: message.videoDurationSeconds,
      chapters: message.chapters,
      onProgress,
      signal,
      onPartial
    }
  );
  const fallbackTitle = message.videoTitle?.trim();
  const videoTitle =
    analyzed.videoTitle === "Untitled Lecture" && fallbackTitle
      ? fallbackTitle
      : analyzed.videoTitle;

  return {
    ok: true,
    data: {
      ...analyzed,
      videoTitle
    }
  };
}

async function handleRuntimeMessage(
  message: ChromeMessage
): Promise<MessageResponse<unknown>> {
  switch (message.type) {
    case "ANALYZE_VIDEO": {
      return runAnalyzeVideo(message);
    }

    case "OPEN_PDF_EXPORT": {
      const url = chrome.runtime.getURL(
        `src/notes/notes.html?videoId=${encodeURIComponent(message.videoId)}`
      );
      await chrome.tabs.create({ url });
      return { ok: true, data: { url } };
    }

    case "GET_LECTURE": {
      const lecture = await getLecture(message.videoId);
      return { ok: true, data: lecture ?? null };
    }

    case "SAVE_LECTURE": {
      const saved = await saveLecture(message.lecture);
      return { ok: true, data: saved };
    }

    case "DELETE_LECTURE": {
      await deleteLecture(message.videoId);
      return { ok: true, data: null };
    }

    case "LIST_LECTURES": {
      const lectures = await listLectures();
      return { ok: true, data: lectures };
    }

    default:
      return {
        ok: false,
        error: `Message type "${message.type}" is not handled by the service worker.`
      };
  }
}

chrome.runtime.onMessage.addListener(
  (message: ChromeMessage, _sender, sendResponse) => {
    if (!message || typeof message.type !== "string") {
      return false;
    }

    handleRuntimeMessage(message)
      .then((res) => {
        try {
          sendResponse(res);
        } catch {
          // Port may have closed before response completed.
        }
      })
      .catch((err: unknown) => {
        try {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err)
          });
        } catch {
          // Port may have closed before response completed.
        }
      });

    return true;
  }
);

chrome.runtime.onConnect?.addListener((port) => {
  if (port.name !== "qwerty-analyze") {
    return;
  }

  let disconnected = false;
  let started = false;
  const controller = new AbortController();

  const safePost = (payload: AnalyzePortEvent) => {
    if (disconnected) return;
    try {
      port.postMessage(payload);
    } catch {
      disconnected = true;
    }
  };

  // Keep the MV3 service worker awake during long multimodal Gemini calls.
  const keepAliveTimer = setInterval(() => {
    if (disconnected) return;
    try {
      chrome.runtime.getPlatformInfo?.(() => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Ignore if unavailable.
    }
    safePost({ type: "PING" });
  }, 20_000);

  const cleanup = () => {
    clearInterval(keepAliveTimer);
  };

  port.onDisconnect.addListener(() => {
    disconnected = true;
    controller.abort();
    cleanup();
  });

  port.onMessage.addListener((message: ChromeMessage) => {
    if (started || !message || message.type !== "ANALYZE_VIDEO") {
      return;
    }
    started = true;

    void runAnalyzeVideo(
      message,
      (msg, pct) => safePost({ type: "PROGRESS", msg, pct }),
      controller.signal,
      (data) => safePost({ type: "PARTIAL", data })
    )
      .then((response) => {
        safePost({ type: "RESULT", response });
      })
      .catch((err: unknown) => {
        safePost({
          type: "RESULT",
          response: {
            ok: false,
            error: err instanceof Error ? err.message : String(err)
          }
        });
      })
      .finally(() => {
        cleanup();
        if (!disconnected) {
          try {
            port.disconnect();
          } catch {
            // Already disconnected.
          }
        }
      });
  });
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "manual-snap") return;

  void (async () => {
    try {
      const [activeTab] = await chrome.tabs.query({
        active: true,
        currentWindow: true
      });
      if (!activeTab?.id || !activeTab.url?.includes("youtube.com/watch")) {
        return;
      }
      const msg: ChromeMessage = { type: "MANUAL_SNAP" };
      await chrome.tabs.sendMessage(activeTab.id, msg);
    } catch {
      // Ignore if content script is not mounted on the active tab.
    }
  })();
});
