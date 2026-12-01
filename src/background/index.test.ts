import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChromeMessage, LectureRecord, MessageResponse } from "../types/qwerty";

type RuntimeListener = (
  message: ChromeMessage,
  sender: unknown,
  sendResponse: (res: MessageResponse<unknown>) => void
) => boolean;

type CommandListener = (command: string) => void;

describe("background service worker", () => {
  let runtimeListener: RuntimeListener | undefined;
  let commandListener: CommandListener | undefined;
  const mockCreateTab = vi.fn(async () => ({ id: 99 }));
  const mockSendTabMessage = vi.fn(async () => ({ ok: true }));
  const mockQueryTabs = vi.fn(async () => [
    { id: 42, url: "https://www.youtube.com/watch?v=abc123" }
  ]);
  const mockStorageGet = vi.fn(async () => ({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    sidebarOpen: true
  }));

  beforeEach(async () => {
    vi.resetModules();
    runtimeListener = undefined;
    commandListener = undefined;
    mockCreateTab.mockClear();
    mockSendTabMessage.mockClear();
    mockQueryTabs.mockClear();
    mockStorageGet.mockClear();

    vi.stubGlobal("chrome", {
      storage: {
        local: {
          get: mockStorageGet
        }
      },
      tabs: {
        create: mockCreateTab,
        query: mockQueryTabs,
        sendMessage: mockSendTabMessage
      },
      runtime: {
        getURL: (path: string) => `chrome-extension://test-ext-id/${path}`,
        onMessage: {
          addListener: (fn: RuntimeListener) => {
            runtimeListener = fn;
          }
        }
      },
      commands: {
        onCommand: {
          addListener: (fn: CommandListener) => {
            commandListener = fn;
          }
        }
      }
    });

    await import("./index");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function dispatchMessage<T>(message: ChromeMessage): Promise<MessageResponse<T>> {
    return new Promise((resolve) => {
      expect(runtimeListener).toBeDefined();
      const keepAlive = runtimeListener!(message, {}, (response) => {
        resolve(response as MessageResponse<T>);
      });
      expect(keepAlive).toBe(true);
    });
  }

  it("handles SAVE_LECTURE, GET_LECTURE, LIST_LECTURES, and DELETE_LECTURE via extension DB", async () => {
    const lecture: LectureRecord = {
      videoId: "bg-vid-1",
      videoUrl: "https://www.youtube.com/watch?v=bg-vid-1",
      videoTitle: "Background RPC Lecture",
      summary: "Summary",
      sections: [],
      updatedAt: 5000
    };

    const saved = await dispatchMessage<LectureRecord>({
      type: "SAVE_LECTURE",
      lecture
    });
    expect(saved).toEqual({ ok: true, data: lecture });

    const fetched = await dispatchMessage<LectureRecord | null>({
      type: "GET_LECTURE",
      videoId: "bg-vid-1"
    });
    expect(fetched).toEqual({ ok: true, data: lecture });

    const listed = await dispatchMessage<LectureRecord[]>({
      type: "LIST_LECTURES"
    });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.data.some((item) => item.videoId === "bg-vid-1")).toBe(true);
    }

    const deleted = await dispatchMessage<null>({
      type: "DELETE_LECTURE",
      videoId: "bg-vid-1"
    });
    expect(deleted).toEqual({ ok: true, data: null });
  });

  it("opens notes.html with encoded videoId on OPEN_PDF_EXPORT", async () => {
    const res = await dispatchMessage<{ url: string }>({
      type: "OPEN_PDF_EXPORT",
      videoId: "vid&1"
    });

    expect(res).toEqual({
      ok: true,
      data: { url: "chrome-extension://test-ext-id/src/notes/notes.html?videoId=vid%261" }
    });
    expect(mockCreateTab).toHaveBeenCalledWith({
      url: "chrome-extension://test-ext-id/src/notes/notes.html?videoId=vid%261"
    });
  });

  it("forwards manual-snap command to active YouTube watch tab", async () => {
    expect(commandListener).toBeDefined();
    commandListener!("manual-snap");
    await vi.waitFor(() => {
      expect(mockSendTabMessage).toHaveBeenCalledWith(42, { type: "MANUAL_SNAP" });
    });
  });

  it("returns structured error envelope when ANALYZE_VIDEO has missing API key", async () => {
    mockStorageGet.mockResolvedValueOnce({
      apiKey: "",
      model: "gemini-2.5-flash",
      sidebarOpen: true
    });

    const res = await dispatchMessage({
      type: "ANALYZE_VIDEO",
      videoUrl: "https://www.youtube.com/watch?v=abc123"
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("MISSING_API_KEY");
    }
  });
});
