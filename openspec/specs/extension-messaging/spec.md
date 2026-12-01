# extension-messaging Specification

## Purpose

Defines the shared message passing, settings, and content-to-UI capture bridge contracts that decouple Qwerty modules across extension execution contexts.

## Requirements

### Requirement: Typed Chrome runtime message contracts
The system SHALL define a single discriminated union for all cross-context extension messages covering video analysis (`ANALYZE_VIDEO`), manual screenshot capture (`MANUAL_SNAP`), sidebar visibility (`TOGGLE_SIDEBAR`), PDF export (`OPEN_PDF_EXPORT`), and lecture CRUD (`GET_LECTURE`, `SAVE_LECTURE`, `DELETE_LECTURE`, `LIST_LECTURES`).

#### Scenario: Compiler verification of message payloads
- **WHEN** a sender or listener handles any extension message type
- **THEN** TypeScript enforces exact payload fields for every message variant without duplicate interface definitions across modules

### Requirement: Structured async response envelope
Every asynchronous Chrome runtime message handler SHALL return `true` synchronously to keep the message channel open and resolve with a structured `{ ok: true, data }` or `{ ok: false, error }` response envelope.

#### Scenario: Handling async background errors cleanly
- **WHEN** a background handler fails during lecture analysis or storage access
- **THEN** the caller receives `{ ok: false, error }` with a human-readable message rather than an unresolved closed-port runtime error

### Requirement: Decoupled video capture bridge contract
The content script and sidebar UI SHALL communicate player operations through a single typed capture bridge interface exposing `getVideoId`, `seekVideoTo`, `captureCurrentFrame`, and `captureAllSections`.

#### Scenario: Independent sidebar and capture compilation
- **WHEN** the sidebar component consumes the capture bridge interface without importing DOM video capture internals
- **THEN** both modules type-check cleanly against the shared contract

### Requirement: User settings contract with valid Gemini API model defaults
The settings contract SHALL store the user's Gemini API key, selected Gemini Developer API model identifier (defaulting to `gemini-2.5-flash` with `gemini-2.5-pro` supported and custom model identifiers permitted), and sidebar visibility preference.

#### Scenario: Settings contract validation
- **WHEN** settings are persisted or read from extension storage
- **THEN** the model field carries a valid Gemini API identifier rather than a host-IDE label
