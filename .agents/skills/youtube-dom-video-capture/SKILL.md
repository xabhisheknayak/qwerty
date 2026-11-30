---
name: youtube-dom-video-capture
description: >-
  YouTube SPA navigation handling, HTML5 video seeking with decode verification,
  offscreen canvas JPEG frame capture, and Shadow DOM mounting across fullscreen changes.
  Use when working on src/content/videoCapture.ts or src/content/index.tsx.
---

# YouTube DOM & Video Capture Skill

Use this skill when building or maintaining YouTube watch-page detection, HTML5 `<video>` frame capture, or Shadow DOM UI mounting in Qwerty.

## Procedures

1. **YouTube Watch Detection (`getVideoId`)**
   - Extract `v` from `new URLSearchParams(window.location.search).get("v")`.
   - Only consider active watch pages (`/watch` with a non-empty `v` query parameter).
   - Listen for YouTube's SPA event `yt-navigate-finish` (and `popstate`) to detect video transitions without page reload.

2. **Locating & Seeking `<video>`**
   - Query `document.querySelector<HTMLVideoElement>("video.html5-main-video") ?? document.querySelector<HTMLVideoElement>("video")`.
   - Verify the element exists and has decoded dimensions (`video.videoWidth > 0 && video.videoHeight > 0`).
   - `seekVideoTo(seconds)`: clamp `seconds >= 0` (and `<= video.duration` when finite) and assign `video.currentTime = clamped`.

3. **Single Frame Capture (`captureCurrentFrame`)**
   - Draw the active `<video>` onto an offscreen `<canvas>` sized to `video.videoWidth x video.videoHeight`.
   - Export `canvas.toDataURL("image/jpeg", 0.75)`.
   - Return `{ dataUrl, timestampSeconds, timestampLabel }` using `formatTimestamp` from `src/lib/time.ts` without altering playback state.

4. **Batch Section Capture (`captureAllSections`)**
   - Record original `{ currentTime, muted, paused }` before modifying player state.
   - Mute (`video.muted = true`) and pause (`video.pause()`) before seeking.
   - Wrap the entire loop in `try { ... } finally { ... }` so original `muted`, `currentTime`, and `paused` (`video.play().catch(() => {})` if originally playing) are ALWAYS restored, even on error.
   - For each section:
     - Call `onProgress(\`Capturing ${idx + 1}/${sections.length}: ${section.topic}\`, pct)`.
     - Set `video.currentTime = targetSeconds` and wait for `seeked` wrapped in a **5-second timeout fallback** (`Promise.race`) so buffering stalls never hang capture.
     - Wait until `video.readyState >= 3` (bounded short poll, e.g., up to 2s) plus a **350ms** settle delay before drawing to `<canvas>`.
     - Attach `screenshotDataUrl` onto the cloned section object.

5. **Shadow DOM Mounting & Fullscreen Persistence (`src/content/index.tsx`)**
   - Create host `<div id="qwerty-shadow-host">` with `position: fixed; top: 0; right: 0; z-index: 2147483647;` (pointer-events only on interactive panel/pill).
   - Attach an open shadow root (`host.attachShadow({ mode: "open" })`).
   - Import `../index.css?inline` and `katex/dist/katex.min.css?inline`. Rewrite any relative or `/assets/...` font `url(...)` references in KaTeX CSS to `chrome.runtime.getURL(...)` before injecting `<style>` into the shadow root so fonts resolve from the extension origin.
   - Listen to `fullscreenchange` and re-append `#qwerty-shadow-host` to `document.fullscreenElement || document.body`.
