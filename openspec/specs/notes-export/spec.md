# notes-export Specification

## Purpose

Defines the printable study-guide viewer (`notes.html?videoId=...`) for rendering saved lectures with locally bundled math, native Chrome PDF export, and Markdown download.

## Requirements

### Requirement: Lecture study-guide loading and error state
The notes viewer SHALL read the `videoId` query parameter, load the matching lecture record from extension-origin IndexedDB, and render either the complete study guide (title, YouTube link, summary, and ordered sections) or a clear empty/not-found message when no record exists.

#### Scenario: Opening notes viewer for a saved lecture
- **WHEN** `notes.html?videoId=<id>` is opened for a persisted lecture
- **THEN** the page displays the lecture title, source YouTube link, summary, and all sections with timestamps, screenshots, rendered notes, and Q&A blocks

### Requirement: Local Markdown and KaTeX math rendering
The notes viewer SHALL render Markdown notes, code blocks, and inline (`$...$`) or block (`$$...$$`) LaTeX equations using locally bundled styles and fonts with zero external CDN requests.

#### Scenario: Rendering equations in printable view
- **WHEN** a section contains `$e^{i\pi}+1=0$` or `$$\int_0^1 x^2\,dx$$`
- **THEN** KaTeX renders crisp formatted mathematical typography using bundled local assets

### Requirement: Print-safe PDF export and Markdown download
The notes viewer SHALL provide a sticky non-printing toolbar (`@media print` hidden) with Save as PDF (`window.print()`) and Download Markdown (`.md`) actions, applying `break-inside: avoid` and `page-break-inside: avoid` on section cards so screenshots, headings, and notes do not split across PDF pages.

#### Scenario: Exporting PDF and Markdown
- **WHEN** the user clicks Save as PDF or Download Markdown
- **THEN** Save as PDF invokes native browser printing with toolbar hidden and section cards protected against mid-page splits, and Download Markdown downloads a `.md` file containing the lecture title, summary, timestamps, notes, and Q&A
