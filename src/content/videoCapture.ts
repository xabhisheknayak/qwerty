import { formatTimestamp } from "../lib/time";
import type {
  CaptureBridge,
  CaptureFrameResult,
  LectureSection,
  VideoChapter
} from "../types/qwerty";

export { formatTimestamp };

const SEEK_TIMEOUT_MS = 5000;
const READY_STATE_POLL_MAX_MS = 2000;
const READY_STATE_POLL_EXTENDED_MS = 4500;
const SETTLE_DELAY_MS = 350;
const DUPLICATE_FRAME_RETRY_MS = 300;
const MAX_CAPTURE_WIDTH = 1280;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extracts the YouTube `v` query parameter from a watch URL search string.
 */
export function getVideoId(
  search: string = typeof window !== "undefined" ? window.location.search : ""
): string | null {
  const value = new URLSearchParams(search).get("v")?.trim();
  return value ? value : null;
}

function getYouTubeVideoElement(): HTMLVideoElement {
  const video =
    document.querySelector<HTMLVideoElement>("#movie_player video.html5-main-video") ??
    document.querySelector<HTMLVideoElement>("video.html5-main-video") ??
    document.querySelector<HTMLVideoElement>("video");

  if (!video) {
    throw new Error("Could not find an active YouTube <video> element on this page.");
  }
  return video;
}

function isAdPlayingOnVideo(video: HTMLVideoElement): boolean {
  const maybeEl = video as HTMLVideoElement & {
    closest?: (selector: string) => Element | null;
  };
  return Boolean(maybeEl.closest?.(".ad-showing"));
}

function parseClockStringToSeconds(raw: string): number | null {
  const cleaned = raw.trim();
  if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(cleaned)) {
    return null;
  }
  const parts = cleaned.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }
  if (parts.length === 2) {
    return parts[0]! * 60 + parts[1]!;
  }
  return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
}

/**
 * Reads the active YouTube lecture duration in whole seconds when ready.
 */
export function getVideoDurationSeconds(): number | null {
  try {
    const video = getYouTubeVideoElement();
    if (isAdPlayingOnVideo(video)) {
      return null;
    }
    if (Number.isFinite(video.duration) && video.duration > 0) {
      return Math.round(video.duration);
    }
  } catch {
    // Video element may not be mounted yet.
  }

  if (typeof document !== "undefined" && typeof document.querySelector === "function") {
    const durationEl = document.querySelector<HTMLElement>(".ytp-time-duration");
    if (durationEl?.textContent) {
      const parsed = parseClockStringToSeconds(durationEl.textContent);
      if (parsed !== null && parsed > 0) {
        return parsed;
      }
    }
  }

  return null;
}

/**
 * Extracts YouTube chapter markers from the watch page DOM (if present)
 * to anchor Gemini's lecture timeline against progressive timestamp drift.
 */
export function getVideoChapters(): VideoChapter[] {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") {
    return [];
  }

  const bySeconds = new Map<number, VideoChapter>();

  const markerNodes = document.querySelectorAll<HTMLElement>(
    "ytd-macro-markers-list-item-renderer"
  );
  markerNodes.forEach((node) => {
    const timeText = node.querySelector<HTMLElement>("#time")?.textContent?.trim() ?? "";
    const titleText =
      node.querySelector<HTMLElement>("h4, #details h4, .macro-markers")?.textContent?.trim() ??
      "";
    const seconds = parseClockStringToSeconds(timeText);
    if (seconds !== null && titleText && !bySeconds.has(seconds)) {
      bySeconds.set(seconds, {
        timestampSeconds: seconds,
        timestampLabel: formatTimestamp(seconds),
        title: titleText
      });
    }
  });

  if (bySeconds.size === 0) {
    const descLinks = document.querySelectorAll<HTMLAnchorElement>(
      "#description-inline-expander a[href*='t='], #description a[href*='t=']"
    );
    descLinks.forEach((anchor) => {
      const timeText = anchor.textContent?.trim() ?? "";
      const seconds = parseClockStringToSeconds(timeText);
      if (seconds === null || bySeconds.has(seconds)) return;

      const nextText = anchor.nextSibling?.textContent ?? "";
      const lineTitle = nextText
        .split(/\r?\n/)[0]
        ?.replace(/^[\s\-–—:|•]+/, "")
        .trim();
      if (lineTitle) {
        bySeconds.set(seconds, {
          timestampSeconds: seconds,
          timestampLabel: formatTimestamp(seconds),
          title: lineTitle.slice(0, 120)
        });
      }
    });
  }

  return Array.from(bySeconds.values())
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds)
    .slice(0, 50);
}

function clampVideoTime(video: HTMLVideoElement, seconds: number): number {
  const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (Number.isFinite(video.duration) && video.duration > 0) {
    return Math.min(safeSeconds, Math.max(0, video.duration - 0.1));
  }
  return safeSeconds;
}

/**
 * Seeks the active YouTube player to `seconds`.
 */
export function seekVideoTo(seconds: number): void {
  const video = getYouTubeVideoElement();
  video.currentTime = clampVideoTime(video, seconds);
}

/**
 * Draws the current decoded `<video>` frame onto an offscreen canvas and returns
 * a 0.75-quality JPEG data URL plus timestamp metadata.
 */
export async function captureCurrentFrame(): Promise<CaptureFrameResult> {
  const video = getYouTubeVideoElement();
  if (video.videoWidth <= 0 || video.videoHeight <= 0) {
    throw new Error("Video frame is not ready yet (dimensions are 0x0).");
  }

  const scale =
    video.videoWidth > MAX_CAPTURE_WIDTH ? MAX_CAPTURE_WIDTH / video.videoWidth : 1;
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for screenshot capture.");
  }

  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
  const timestampSeconds = Math.max(0, Math.floor(video.currentTime));

  return {
    dataUrl,
    timestampSeconds,
    timestampLabel: formatTimestamp(timestampSeconds)
  };
}

async function performSeek(
  video: HTMLVideoElement,
  clamped: number,
  timeoutMs: number
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (timedOut: boolean) => {
      if (settled) return;
      settled = true;
      video.removeEventListener("seeked", onSeeked);
      clearTimeout(timer);
      resolve(timedOut);
    };

    const onSeeked = () => finish(false);
    const timer = setTimeout(() => finish(true), timeoutMs);

    video.addEventListener("seeked", onSeeked, { once: true });
    video.currentTime = clamped;
  });
}

async function waitForPaintFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== "function") {
    return;
  }
  await Promise.race([
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    }),
    sleep(50)
  ]);
}

async function waitForSeekAndReady(
  video: HTMLVideoElement,
  targetSeconds: number,
  timeoutMs: number = SEEK_TIMEOUT_MS
): Promise<void> {
  const clamped = clampVideoTime(video, targetSeconds);

  const alreadyAtTarget =
    Math.abs(video.currentTime - clamped) < 0.05 &&
    !video.seeking &&
    video.readyState >= 3;

  let didSeekTimeout = false;

  if (!alreadyAtTarget) {
    didSeekTimeout = await performSeek(video, clamped, timeoutMs);
    // YouTube MSE can snap or mis-align an initial seek before chunks settle; retry once.
    if (!didSeekTimeout && Math.abs(video.currentTime - clamped) > 1.5) {
      didSeekTimeout = await performSeek(video, clamped, timeoutMs);
    }
  }

  const pollLimitMs = didSeekTimeout
    ? READY_STATE_POLL_MAX_MS
    : READY_STATE_POLL_EXTENDED_MS;
  const readyStart = Date.now();
  while (
    (video.seeking || video.readyState < 3) &&
    Date.now() - readyStart < pollLimitMs
  ) {
    await sleep(50);
  }

  await sleep(SETTLE_DELAY_MS);
  await waitForPaintFrame();
}

/**
 * Safely mutes and pauses the YouTube video, captures JPEG frames for each
 * section timestamp with a 5-second `seeked` timeout fallback, and restores
 * the user's original playback state in a `finally` block.
 */
export async function captureAllSections(
  sections: LectureSection[],
  onProgress: (msg: string, pct: number) => void
): Promise<LectureSection[]> {
  if (sections.length === 0) {
    return [];
  }

  const video = getYouTubeVideoElement();
  if (isAdPlayingOnVideo(video)) {
    throw new Error(
      "A YouTube ad is currently playing. Wait for or skip the ad, then generate notes again."
    );
  }
  const initialVideoId = getVideoId();
  const origTime = video.currentTime;
  const origMuted = video.muted;
  const origPaused = video.paused;

  const hasNavigatedAway = () =>
    Boolean(initialVideoId && getVideoId() !== initialVideoId);

  const updated: LectureSection[] = [];
  let lastCapturedDataUrl: string | undefined;
  let lastCapturedTarget = -1;

  try {
    video.muted = true;
    video.pause();

    for (let i = 0; i < sections.length; i += 1) {
      if (hasNavigatedAway()) {
        break;
      }

      const section = sections[i];
      onProgress(
        `Capturing slide ${i + 1}/${sections.length} (${section.timestampLabel})...`,
        Math.round((i / sections.length) * 100)
      );

      const safeTarget =
        Number.isFinite(video.duration) &&
        video.duration > 0.5 &&
        section.timestampSeconds >= video.duration - 0.5
          ? Math.max(0, Number((video.duration - 0.5).toFixed(2)))
          : section.timestampSeconds;

      await waitForSeekAndReady(video, safeTarget);

      if (hasNavigatedAway()) {
        break;
      }

      let screenshotDataUrl = section.screenshotDataUrl;
      try {
        const frame = await captureCurrentFrame();
        screenshotDataUrl = frame.dataUrl;

        // If GPU decoder hasn't flushed the previous frame across distant seeks, settle once more.
        if (
          lastCapturedDataUrl &&
          screenshotDataUrl === lastCapturedDataUrl &&
          Math.abs(safeTarget - lastCapturedTarget) >= 2
        ) {
          await sleep(DUPLICATE_FRAME_RETRY_MS);
          await waitForPaintFrame();
          if (!hasNavigatedAway()) {
            const refreshed = await captureCurrentFrame();
            screenshotDataUrl = refreshed.dataUrl;
          }
        }
      } catch {
        // Retry once after a short decode buffer if a frame wasn't ready yet.
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          await sleep(200);
          if (!hasNavigatedAway()) {
            try {
              const retryFrame = await captureCurrentFrame();
              screenshotDataUrl = retryFrame.dataUrl;
            } catch {
              // Keep section text even if a transient frame was not decoded yet.
            }
          }
        }
      }

      if (screenshotDataUrl) {
        lastCapturedDataUrl = screenshotDataUrl;
        lastCapturedTarget = safeTarget;
      }

      updated.push({
        ...section,
        screenshotDataUrl
      });

      onProgress(
        `Captured ${i + 1}/${sections.length}`,
        Math.round(((i + 1) / sections.length) * 100)
      );
    }
  } finally {
    if (!hasNavigatedAway()) {
      video.currentTime = origTime;
      video.muted = origMuted;
      if (!origPaused) {
        void video.play().catch(() => {
          // Autoplay policies or tab backgrounding may reject play() silently.
        });
      } else {
        video.pause();
      }
    }
  }

  return updated;
}

export function createCaptureBridge(): CaptureBridge {
  return {
    getVideoId: () => getVideoId(),
    seekVideoTo,
    captureCurrentFrame,
    captureAllSections,
    getVideoDurationSeconds,
    getVideoChapters
  };
}
