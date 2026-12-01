# lecture-ai-analysis Specification

## Purpose

Defines Gemini multimodal YouTube lecture analysis and MV3 background service worker orchestration for analysis, command forwarding, PDF tab launching, and lecture persistence RPC.

## Requirements

### Requirement: Structured Gemini multimodal lecture analysis
The system SHALL analyze a public YouTube lecture URL using the configured Gemini API key and model in JSON response mode, extracting a lecture title, summary, and chronologically ordered sections containing timestamp seconds, formatted timestamp label, topic, Markdown notes with LaTeX math, and solved Q&A items.

#### Scenario: Successful lecture analysis response
- **WHEN** a valid YouTube lecture URL and API key are submitted for analysis
- **THEN** the analyzer returns a sanitized lecture payload with unique section identifiers, non-negative numeric timestamps, Markdown notes, and structured question-solution pairs

### Requirement: Clear Gemini API and JSON validation errors
The analyzer SHALL validate API responses and parsed JSON payloads, surfacing distinct human-readable error messages for a missing API key, unauthorized or invalid key, unavailable or private video, rate-limit rejection, or malformed JSON.

#### Scenario: Invalid API key or unavailable video
- **WHEN** the Gemini endpoint returns an authentication error or inaccessible-video error
- **THEN** the background handler resolves with `{ ok: false, error }` explaining the specific failure cause

### Requirement: Background service worker routing and storage RPC
The background worker SHALL process `ANALYZE_VIDEO`, `OPEN_PDF_EXPORT`, `GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, and `LIST_LECTURES` messages asynchronously, returning `true` synchronously to hold the Chrome message channel open and responding with `{ ok: true, data }` or `{ ok: false, error }`.

#### Scenario: Content script saves and loads lectures via background RPC
- **WHEN** the YouTube sidebar requests `SAVE_LECTURE` or `GET_LECTURE`
- **THEN** the service worker executes the operation against extension-origin IndexedDB and returns the result envelope

### Requirement: Keyboard command forwarding and PDF tab launch
The background worker SHALL forward `manual-snap` (`Alt+S`) commands as `MANUAL_SNAP` to the active YouTube tab and open `notes.html?videoId=<id>` in a new browser tab upon receiving `OPEN_PDF_EXPORT`.

#### Scenario: Triggering manual snap hotkey on YouTube
- **WHEN** the user presses `Alt+S` while focused on a YouTube watch tab
- **THEN** the background worker sends a `MANUAL_SNAP` message to that tab
