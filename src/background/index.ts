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
      ? stored.model.trim().replace(/^models\//i, "")
      : DEFAULT_MODEL;

  return {
    apiKey: typeof stored.apiKey === "string" ? stored.apiKey : "",
    model: rawModel || DEFAULT_MODEL,
    sidebarOpen: typeof stored.sidebarOpen === "boolean" ? stored.sidebarOpen : true
  };
}

async function handleRuntimeMessage(
  message: ChromeMessage
): Promise<MessageResponse<unknown>> {
  switch (message.type) {
    case "ANALYZE_VIDEO": {
      const settings = await readSettings();
      const analyzed = await analyzeLectureVideo(
        message.videoUrl,
        settings.apiKey,
        settings.model,
        {
          videoDurationSeconds: message.videoDurationSeconds,
          chapters: message.chapters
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
      .then(sendResponse)
      .catch((err: unknown) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        });
      });

    return true;
  }
);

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
