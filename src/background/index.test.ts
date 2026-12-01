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
  let connectListener: ((port: unknown) => void) | undefined;
  let commandListener: CommandListener | undefined;
  const mockCreateTab = vi.fn(async () => ({ id: 99 }));
  const mockSendTabMessage = vi.fn(async () => ({ ok: true }));
  const mockQueryTabs = vi.fn(async () => [
    { id: 42, url: "https://www.youtube.com/watch?v=abc123" }
  ]);
  const mockStorageGet = vi.fn(async () => ({
    apiKey: "test-key",
    model: "gemini-3.8-flash",
    sidebarOpen: true
  }));

  beforeEach(async () => {
    vi.resetModules();
    runtimeListener = undefined;
    connectListener = undefined;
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
        },
        onConnect: {
          addListener: (fn: (port: unknown) => void) => {
            connectListener = fn;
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
      model: "gemini-3.8-flash",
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

  it("streams ANALYZE_VIDEO progress and result over the long-lived qwerty-analyze port", async () => {
    expect(connectListener).toBeDefined();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        videoTitle: "Port Stream Lecture",
                        summary: "Summary",
                        sections: [
                          {
                            topicStartTime: "00:10",
                            topicEndTime: "01:00",
                            screenshotTime: "00:50",
                            topic: "Topic A",
                            notesMarkdown: "Notes A",
                            questions: []
                          }
                        ]
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        )
      )
    );

    const postedEvents: unknown[] = [];
    let portMsgHandler: ((msg: ChromeMessage) => void) | undefined;
    let resolveResult: (() => void) | undefined;
    const resultPromise = new Promise<void>((resolve) => {
      resolveResult = resolve;
    });

    const mockPort = {
      name: "qwerty-analyze",
      postMessage: vi.fn((payload: { type?: string }) => {
        postedEvents.push(payload);
        if (payload?.type === "RESULT") {
          resolveResult?.();
        }
      }),
      disconnect: vi.fn(),
      onMessage: {
        addListener: (fn: (msg: ChromeMessage) => void) => {
          portMsgHandler = fn;
        }
      },
      onDisconnect: {
        addListener: vi.fn()
      }
    };

    connectListener!(mockPort);
    expect(portMsgHandler).toBeDefined();
    portMsgHandler!({
      type: "ANALYZE_VIDEO",
      videoUrl: "https://www.youtube.com/watch?v=portvid"
    });

    await resultPromise;
    const resultEvent = postedEvents.find(
      (e): e is { type: "RESULT"; response: MessageResponse<{ videoTitle: string }> } =>
        Boolean(e && typeof e === "object" && (e as { type?: string }).type === "RESULT")
    );
    expect(resultEvent?.response.ok).toBe(true);
    if (resultEvent?.response.ok) {
      expect(resultEvent.response.data.videoTitle).toBe("Port Stream Lecture");
    }
  });
});
