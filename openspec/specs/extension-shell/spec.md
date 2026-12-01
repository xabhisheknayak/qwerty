# extension-shell Specification

## Purpose

Defines the Manifest V3 Chrome extension shell, permissions boundary, keyboard shortcut registration, and locally bundled build output requirements for Qwerty.

## Requirements

### Requirement: Minimal Manifest V3 permissions and scoped host access
The extension manifest SHALL declare only the `activeTab`, `storage`, and `unlimitedStorage` permissions and restrict host permissions to `https://www.youtube.com/*` and `https://generativelanguage.googleapis.com/*`.

#### Scenario: Manifest permissions audit
- **WHEN** the extension manifest is inspected before or after building
- **THEN** only `activeTab`, `storage`, and `unlimitedStorage` appear in permissions and only YouTube and Gemini API origins appear in host permissions

### Requirement: Local-only asset bundling and CSP compliance
The extension build SHALL bundle all application code, UI styling, icons, and math/editor assets locally without referencing external CDN scripts, stylesheets, fonts, or dynamic code execution (`eval` or `new Function`).

#### Scenario: Production bundle external asset audit
- **WHEN** the built extension bundle is scanned for external `<script>` or `<link>` references and dynamic evaluation
- **THEN** zero external HTTP/HTTPS asset URLs and zero unsafe dynamic evaluation calls are present

### Requirement: Manual snap keyboard command registration
The extension manifest SHALL register a keyboard command named `manual-snap` bound by default to `Alt+S` so users can trigger screenshot capture on demand.

#### Scenario: Command declaration in built manifest
- **WHEN** the built extension manifest is loaded by Chrome
- **THEN** the `manual-snap` command is registered with the `Alt+S` suggested shortcut

### Requirement: Web-accessible printable notes view and extension resources
The extension manifest SHALL expose the printable lecture notes view and required extension-bundled static assets to YouTube watch pages via `web_accessible_resources`.

#### Scenario: Notes viewer resource accessibility
- **WHEN** a user triggers PDF export from a YouTube lecture page or toolbar popup
- **THEN** Chrome permits opening the extension's notes viewer page with a `videoId` query parameter and loading its local assets

### Requirement: Complete unpacked build verification
The extension build pipeline SHALL type-check cleanly and emit a valid Manifest V3 bundle whose declared service worker, content script, popup, icon, and web-accessible entries resolve to generated files.

#### Scenario: Clean build and manifest entry resolution
- **WHEN** type checking and the production extension build are executed
- **THEN** compilation exits with zero errors and every file path referenced in the built manifest exists in the build output directory
