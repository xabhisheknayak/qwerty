# lecture-storage Specification

## Purpose

Defines local browser persistence for Qwerty lecture notebooks, section screenshots, and extension-origin database ownership across all extension contexts.

## Requirements

### Requirement: Extension-origin lecture database ownership
The system SHALL persist all lecture notebooks and captured screenshots inside an IndexedDB database owned by the extension origin rather than the YouTube page origin so all extension views share one store protected by `unlimitedStorage`.

#### Scenario: Cross-context access to saved lecture
- **WHEN** a lecture notebook is saved during a YouTube watch session and later opened from the toolbar popup or printable notes viewer
- **THEN** the popup and notes viewer read the exact same persisted record for that `videoId`

### Requirement: Lecture record structure keyed by YouTube video ID
The lecture store SHALL key every persisted lecture record by its YouTube `videoId` and preserve its video URL, video title, summary, `updatedAt` timestamp, and ordered sections with timestamps, topic, notes, questions, and optional screenshot data.

#### Scenario: Saving and reading back a lecture with sections
- **WHEN** a lecture record containing sections, solved Q&A items, and JPEG screenshot data URLs is saved
- **THEN** retrieving that `videoId` returns the complete record with every section field preserved

### Requirement: Lecture listing and deletion lifecycle
The lecture store SHALL support saving or overwriting a lecture by `videoId`, fetching a single lecture by `videoId`, listing all stored lectures sorted with most recently updated first, and deleting a lecture by `videoId`.

#### Scenario: Listing and deleting lectures
- **WHEN** multiple lectures are saved at different timestamps and one is subsequently deleted
- **THEN** listing returns the remaining lectures ordered by newest `updatedAt` first and fetching the deleted `videoId` returns undefined

### Requirement: Separation of lightweight settings and heavy lecture data
The system SHALL keep user configuration settings (API key, selected model, and UI preferences) separate from lecture records and base64 screenshot payloads so lightweight settings never exceed small extension quota limits.

#### Scenario: Saving lecture screenshots without bloating settings storage
- **WHEN** a lecture containing multiple base64 JPEG section screenshots is saved
- **THEN** the screenshots are written only to IndexedDB lecture storage and never duplicated into `chrome.storage.local`
