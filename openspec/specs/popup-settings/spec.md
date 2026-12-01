# popup-settings Specification

## Purpose

Defines the extension toolbar popup for configuring Gemini BYOK credentials and model preferences, toggling the in-page YouTube sidebar, and managing saved lectures.

## Requirements

### Requirement: Gemini API key and model configuration persistence
The toolbar popup (`320px` width) SHALL provide a masked Gemini API key input and model selector (`gemini-2.5-flash` and `gemini-2.5-pro`, with optional custom model entry) persisted in `chrome.storage.local` with save confirmation feedback.

#### Scenario: Saving API key and model selection
- **WHEN** the user enters a Gemini API key, chooses a model, and saves settings
- **THEN** `chrome.storage.local` stores the updated settings and reloads them the next time the popup opens

### Requirement: Active YouTube tab sidebar toggle control
The toolbar popup SHALL provide a Toggle Sidebar on Current Video action that sends a `TOGGLE_SIDEBAR` message to the active YouTube tab and displays clear feedback if the active tab is not a YouTube page.

#### Scenario: Reopening sidebar from the toolbar popup
- **WHEN** the user opens the popup on an active YouTube `/watch` tab and clicks Toggle Sidebar
- **THEN** the active tab receives `TOGGLE_SIDEBAR` and toggles or reopens the floating panel

### Requirement: Saved lectures browser with quick PDF open and delete
The toolbar popup SHALL list saved lectures from extension-origin storage sorted newest first, offering one-click Open PDF (`notes.html?videoId=...`) and Delete actions for each entry.

#### Scenario: Opening or deleting a saved lecture from popup
- **WHEN** the user clicks Open PDF or Delete on a listed lecture
- **THEN** Open PDF launches `notes.html?videoId=<id>` in a new tab and Delete removes the lecture from storage and updates the list
