# lecture-sidebar Specification

## Purpose

Defines the collapsible in-page YouTube lecture notebook sidebar, autonomous and manual note capture flows, rich math/code editing, and debounced persistence.

## Requirements

### Requirement: Collapsible Askify-style floating sidebar and pill toggle
The sidebar SHALL render as a compact floating pill when minimized and a `400px`-wide floating panel when expanded, toggling visibility via the header minimize control or `TOGGLE_SIDEBAR` runtime messages.

#### Scenario: Reopening a minimized sidebar from toolbar or pill
- **WHEN** the user minimizes the sidebar to its floating pill and clicks the pill or receives a `TOGGLE_SIDEBAR` message
- **THEN** the `400px` notebook panel expands into view

### Requirement: Autonomous lecture note generation with missing-key guidance
The sidebar SHALL provide an Auto-Generate AI Notes action that invokes `ANALYZE_VIDEO`, displays progress while capturing section screenshots via the capture bridge, saves the resulting lecture notebook, and displays a clear inline prompt directing the user to the toolbar popup if no Gemini API key is configured.

#### Scenario: Auto-generate triggered before API key is configured
- **WHEN** the user clicks Auto-Generate AI Notes without a stored Gemini API key
- **THEN** the sidebar shows an inline banner instructing the user to set their API key in the Qwerty toolbar popup without crashing or hanging

### Requirement: Manual snap insertion and runtime command handling
The sidebar SHALL insert a timestamped screenshot section (`isManualSnap: true`) sorted chronologically when the user clicks Snap or when a `MANUAL_SNAP` message arrives via `Alt+S`, and persist the updated notebook automatically.

#### Scenario: Inserting a manual snap during lecture playback
- **WHEN** the user presses `Alt+S` or clicks Snap while watching a YouTube lecture
- **THEN** a new section containing the current timestamp and captured JPEG frame appears in the sidebar and is saved

### Requirement: Interactive section cards with rich math editing and autosave
Each section card SHALL support clicking the timestamp badge to seek the player, expanding the screenshot preview, editing the topic title and notes (with rich text, syntax-highlighted code blocks, and KaTeX math preview), viewing solved Q&A items, deleting the section, and debounced autosaving on edits.

#### Scenario: Editing section notes and deleting a section
- **WHEN** a user modifies a section's topic or Markdown/LaTeX notes or deletes a section card
- **THEN** the updated lecture notebook is persisted to extension-origin storage after the debounce window
