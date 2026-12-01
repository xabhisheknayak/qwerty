# youtube-capture Specification

## Purpose

Defines YouTube watch-page video identification, safe seeking and JPEG frame capture, and isolated Shadow DOM mounting across fullscreen and SPA route transitions.

## Requirements

### Requirement: YouTube video ID extraction and direct seeking
The capture engine SHALL extract the `v` query parameter from YouTube watch URLs and seek the active HTML5 `<video>` element to any requested timestamp in seconds.

#### Scenario: Clicking a timestamp seeks the player
- **WHEN** the user triggers a jump to `862` seconds on a YouTube `/watch?v=...` page
- **THEN** the active `<video>` element's `currentTime` updates to `862` seconds

### Requirement: Single-frame JPEG capture at 0.75 quality
The capture engine SHALL draw the active `<video>` frame onto an offscreen canvas and return a `0.75`-quality JPEG data URL together with the current timestamp in seconds and a formatted `MM:SS` or `HH:MM:SS` label.

#### Scenario: Capturing the current lecture frame
- **WHEN** manual frame capture is invoked while a YouTube video has decoded dimensions
- **THEN** the engine returns a JPEG data URL and matching formatted timestamp label without altering playback continuity

### Requirement: Safe batch section capture with state restoration and timeout fallback
During batch section capture, the engine SHALL mute and pause the video, seek to each section timestamp, wait for `seeked`, `readyState >= 3` (or a 5-second timeout fallback), and a 350ms settle delay before capturing JPEG frames, and restore the user's original `currentTime`, `muted`, and `paused` state in a `finally` block.

#### Scenario: Buffering stall does not hang batch capture
- **WHEN** a video seek stalls on buffering for longer than 5 seconds during batch capture
- **THEN** the timeout fallback allows capture to proceed or skip gracefully and the player's original `currentTime`, `muted`, and `paused` state are still restored afterward

### Requirement: Isolated Shadow DOM mount with fullscreen and SPA persistence
The content script SHALL mount the sidebar inside an isolated Shadow DOM host (`#qwerty-shadow-host`) fixed on the right edge at maximum `z-index` with `?inline` bundled styles, re-parent the host into `document.fullscreenElement || document.body` on `fullscreenchange`, and refresh state on `yt-navigate-finish` SPA navigations.

#### Scenario: Toggling fullscreen and switching videos without reload
- **WHEN** the user enters YouTube fullscreen mode and later navigates to another YouTube video via in-page SPA routing
- **THEN** the Shadow DOM sidebar remains visible above the fullscreen player and updates cleanly to the new `videoId`
