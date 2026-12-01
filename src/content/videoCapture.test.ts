import { afterEach, describe, expect, it, vi } from "vitest";
import {
  captureAllSections,
  formatTimestamp,
  getVideoChapters,
  getVideoDurationSeconds,
  getVideoId
} from "./videoCapture";
import type { LectureSection } from "../types/qwerty";

describe("videoCapture utilities", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("extracts videoId from YouTube watch query strings", () => {
    expect(getVideoId("?v=dQw4w9WgXcQ&t=42s")).toBe("dQw4w9WgXcQ");
    expect(getVideoId("?list=PL123")).toBeNull();
    expect(getVideoId("")).toBeNull();
  });

  it("formats seconds as MM:SS and HH:MM:SS", () => {
    expect(formatTimestamp(0)).toBe("00:00");
    expect(formatTimestamp(65)).toBe("01:05");
    expect(formatTimestamp(3661)).toBe("1:01:01");
    expect(formatTimestamp(-10)).toBe("00:00");
  });

  it("waits for seeked before capturing and restores playback state in finally", async () => {
    vi.useFakeTimers();

    const listeners = new Map<string, Array<() => void>>();
    let currentTime = 12;

    const mockVideo = {
      get currentTime() {
        return currentTime;
      },
      set currentTime(val: number) {
        currentTime = val;
        // Simulate asynchronous browser seeked event (50ms later)
        setTimeout(() => {
          const handlers = listeners.get("seeked") ?? [];
          listeners.delete("seeked");
          handlers.forEach((fn) => fn());
        }, 50);
      },
      duration: 600,
      readyState: 4,
      muted: false,
      paused: false,
      videoWidth: 1920,
      videoHeight: 1080,
      pause: vi.fn(() => {
        mockVideo.paused = true;
      }),
      play: vi.fn(async () => {
        mockVideo.paused = false;
      }),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        const list = listeners.get(event) ?? [];
        list.push(cb);
        listeners.set(event, list);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        const list = listeners.get(event) ?? [];
        listeners.set(
          event,
          list.filter((fn) => fn !== cb)
        );
      })
    };

    const drawImage = vi.fn();
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage })),
      toDataURL: vi.fn(() => "data:image/jpeg;base64,MOCKFRAME")
    };

    vi.stubGlobal("document", {
      querySelector: vi.fn(() => mockVideo),
      createElement: vi.fn(() => mockCanvas)
    });

    const sections: LectureSection[] = [
      {
        id: "s1",
        timestampSeconds: 120,
        timestampLabel: "02:00",
        topic: "Slide 1",
        notesMarkdown: "Notes",
        questions: []
      }
    ];

    const promise = captureAllSections(sections, vi.fn());
    await vi.runAllTimersAsync();
    const captured = await promise;

    expect(captured[0]?.screenshotDataUrl).toBe("data:image/jpeg;base64,MOCKFRAME");
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(mockCanvas.width).toBe(1280);
    expect(mockCanvas.height).toBe(720);
    expect(mockVideo.currentTime).toBe(12);
    expect(mockVideo.muted).toBe(false);
    expect(mockVideo.play).toHaveBeenCalledTimes(1);
  });

  it("falls back after 5-second seeked timeout and restores paused state when video stalls", async () => {
    vi.useFakeTimers();

    const mockVideo = {
      currentTime: 45,
      duration: 600,
      readyState: 2,
      muted: false,
      paused: true,
      videoWidth: 0,
      videoHeight: 0,
      pause: vi.fn(),
      play: vi.fn(async () => {}),
      addEventListener: vi.fn(), // Never fires "seeked"
      removeEventListener: vi.fn()
    };

    vi.stubGlobal("document", {
      querySelector: vi.fn(() => mockVideo),
      createElement: vi.fn()
    });

    const sections: LectureSection[] = [
      {
        id: "s-stall",
        timestampSeconds: 200,
        timestampLabel: "03:20",
        topic: "Stalled Frame",
        notesMarkdown: "Should survive buffering stall",
        questions: []
      }
    ];

    const promise = captureAllSections(sections, vi.fn());
    await vi.advanceTimersByTimeAsync(8000);
    const result = await promise;

    expect(result).toHaveLength(1);
    expect(result[0]?.topic).toBe("Stalled Frame");
    expect(result[0]?.screenshotDataUrl).toBeUndefined();
    expect(mockVideo.currentTime).toBe(45);
    expect(mockVideo.muted).toBe(false);
    expect(mockVideo.play).not.toHaveBeenCalled();
    expect(mockVideo.pause).toHaveBeenCalled();
  });

  it("aborts capture without restoring stale playback state when SPA navigation changes videoId", async () => {
    vi.useFakeTimers();

    const mockWindow = { location: { search: "?v=videoA" } };
    vi.stubGlobal("window", mockWindow);

    let currentTime = 10;
    const listeners = new Map<string, Array<() => void>>();

    const mockVideo = {
      get currentTime() {
        return currentTime;
      },
      set currentTime(val: number) {
        currentTime = val;
        // Simulate SPA navigation to videoB right after first seek starts
        mockWindow.location.search = "?v=videoB";
        setTimeout(() => {
          const handlers = listeners.get("seeked") ?? [];
          listeners.delete("seeked");
          handlers.forEach((fn) => fn());
        }, 20);
      },
      duration: 600,
      readyState: 4,
      muted: false,
      paused: false,
      videoWidth: 1280,
      videoHeight: 720,
      pause: vi.fn(() => {
        mockVideo.paused = true;
      }),
      play: vi.fn(async () => {
        mockVideo.paused = false;
      }),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        const list = listeners.get(event) ?? [];
        list.push(cb);
        listeners.set(event, list);
      }),
      removeEventListener: vi.fn()
    };

    vi.stubGlobal("document", {
      querySelector: vi.fn(() => mockVideo),
      createElement: vi.fn()
    });

    const sections: LectureSection[] = [
      {
        id: "s1",
        timestampSeconds: 120,
        timestampLabel: "02:00",
        topic: "Slide 1",
        notesMarkdown: "Notes",
        questions: []
      },
      {
        id: "s2",
        timestampSeconds: 240,
        timestampLabel: "04:00",
        topic: "Slide 2",
        notesMarkdown: "Notes 2",
        questions: []
      }
    ];

    const promise = captureAllSections(sections, vi.fn());
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result).toHaveLength(0);
    // Should NOT seek back to old videoA origTime (10) after navigating to videoB
    expect(mockVideo.currentTime).toBe(120);
    expect(mockVideo.play).not.toHaveBeenCalled();
  });

  it("captures fractional pre-transition timestamps (0.5s before topic end) for every topic", async () => {
    vi.useFakeTimers();

    const seekTargets: number[] = [];
    let currentTime = 0;
    const listeners = new Map<string, Array<() => void>>();

    const mockVideo = {
      get currentTime() {
        return currentTime;
      },
      set currentTime(val: number) {
        currentTime = val;
        seekTargets.push(val);
        setTimeout(() => {
          const handlers = listeners.get("seeked") ?? [];
          listeners.delete("seeked");
          handlers.forEach((fn) => fn());
        }, 20);
      },
      duration: 300,
      readyState: 4,
      muted: false,
      paused: true,
      videoWidth: 1280,
      videoHeight: 720,
      pause: vi.fn(),
      play: vi.fn(async () => {}),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        const list = listeners.get(event) ?? [];
        list.push(cb);
        listeners.set(event, list);
      }),
      removeEventListener: vi.fn()
    };

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage: vi.fn() })),
      toDataURL: vi.fn(() => "data:image/jpeg;base64,TOPICSHOT")
    };

    vi.stubGlobal("document", {
      querySelector: vi.fn(() => mockVideo),
      createElement: vi.fn(() => mockCanvas)
    });

    const sections: LectureSection[] = [
      {
        id: "t1",
        timestampSeconds: 119.5,
        timestampLabel: "01:59",
        topic: "Topic 1",
        notesMarkdown: "Notes 1",
        questions: []
      },
      {
        id: "t2",
        timestampSeconds: 300,
        timestampLabel: "05:00",
        topic: "Topic 2 (at video end)",
        notesMarkdown: "Notes 2",
        questions: []
      }
    ];

    const promise = captureAllSections(sections, vi.fn());
    await vi.runAllTimersAsync();
    const captured = await promise;

    expect(captured).toHaveLength(2);
    expect(captured[0]?.screenshotDataUrl).toBe("data:image/jpeg;base64,TOPICSHOT");
    expect(captured[1]?.screenshotDataUrl).toBe("data:image/jpeg;base64,TOPICSHOT");
    // First two seeks are Topic 1 (119.5) and Topic 2 (clamped to duration - 0.5 = 299.5), then restore (0)
    expect(seekTargets).toEqual([119.5, 299.5, 0]);
  });

  it("re-seeks if currentTime misses target and refreshes duplicate stale frames across distant timestamps", async () => {
    vi.useFakeTimers();

    let currentTime = 0;
    let firstSeekDone = false;
    let captureCount = 0;
    const listeners = new Map<string, Array<() => void>>();

    const mockVideo = {
      seeking: false,
      get currentTime() {
        return currentTime;
      },
      set currentTime(val: number) {
        if (val === 100 && !firstSeekDone) {
          // Simulate YouTube snapping first seek back near 0 before MSE settles.
          firstSeekDone = true;
          currentTime = 2;
        } else {
          currentTime = val;
        }
        setTimeout(() => {
          const handlers = listeners.get("seeked") ?? [];
          listeners.delete("seeked");
          handlers.forEach((fn) => fn());
        }, 20);
      },
      duration: 600,
      readyState: 4,
      muted: false,
      paused: true,
      videoWidth: 1280,
      videoHeight: 720,
      pause: vi.fn(),
      play: vi.fn(async () => {}),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        const list = listeners.get(event) ?? [];
        list.push(cb);
        listeners.set(event, list);
      }),
      removeEventListener: vi.fn()
    };

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({ drawImage: vi.fn() })),
      toDataURL: vi.fn(() => {
        captureCount += 1;
        // 1st capture: frame A; 2nd capture (stale GPU frame for section 2): still frame A; 3rd capture (refreshed): frame B
        return captureCount <= 2
          ? "data:image/jpeg;base64,FRAME_A"
          : "data:image/jpeg;base64,FRAME_B";
      })
    };

    vi.stubGlobal("document", {
      querySelector: vi.fn(() => mockVideo),
      createElement: vi.fn(() => mockCanvas)
    });

    const sections: LectureSection[] = [
      {
        id: "s1",
        timestampSeconds: 100,
        timestampLabel: "01:40",
        topic: "Topic 1",
        notesMarkdown: "Notes 1",
        questions: []
      },
      {
        id: "s2",
        timestampSeconds: 250,
        timestampLabel: "04:10",
        topic: "Topic 2",
        notesMarkdown: "Notes 2",
        questions: []
      }
    ];

    const promise = captureAllSections(sections, vi.fn());
    await vi.runAllTimersAsync();
    const captured = await promise;

    expect(captured).toHaveLength(2);
    expect(captured[0]?.screenshotDataUrl).toBe("data:image/jpeg;base64,FRAME_A");
    expect(captured[1]?.screenshotDataUrl).toBe("data:image/jpeg;base64,FRAME_B");
    expect(captureCount).toBe(3);
  });

  it("reads video duration and YouTube chapters from the page DOM", () => {
    const mockVideo = { duration: 1845.2 };
    const chapterMarkers = [
      {
        querySelector: (sel: string) =>
          sel === "#time"
            ? { textContent: "00:00" }
            : { textContent: "Introduction" }
      },
      {
        querySelector: (sel: string) =>
          sel === "#time"
            ? { textContent: "12:30" }
            : { textContent: "Eigenvalues" }
      }
    ];

    vi.stubGlobal("document", {
      querySelector: vi.fn(() => mockVideo),
      querySelectorAll: vi.fn((sel: string) =>
        sel === "ytd-macro-markers-list-item-renderer" ? chapterMarkers : []
      )
    });

    expect(getVideoDurationSeconds()).toBe(1845);
    expect(getVideoChapters()).toEqual([
      { timestampSeconds: 0, timestampLabel: "00:00", title: "Introduction" },
      { timestampSeconds: 750, timestampLabel: "12:30", title: "Eigenvalues" }
    ]);
  });
});
