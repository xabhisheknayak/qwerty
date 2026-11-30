---
name: gemini-multimodal-json
description: >-
  Google Gemini REST API multimodal YouTube lecture analysis using file_data.file_uri,
  strict JSON output mode, LaTeX math formatting, and resilient response parsing/error mapping.
  Use when editing src/lib/gemini.ts or handling ANALYZE_VIDEO flows.
---

# Gemini Multimodal JSON Analysis Skill

Use this skill when building, modifying, or testing Qwerty's Gemini YouTube lecture analyzer (`src/lib/gemini.ts`).

## API & Prompt Contract

1. **Endpoint & Payload**
   - Call `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`.
   - Pass the YouTube watch URL in `contents[0].parts` as `{ file_data: { file_uri: youtubeUrl } }` paired with the structured analysis prompt.
   - Set `generationConfig: { responseMimeType: "application/json", temperature: 0.2 }`.

2. **Structured JSON Extraction**
   - Prompt Gemini to detect every slide change, whiteboard update, diagram, topic shift, and solved question/example.
   - Require exact `timestampSeconds` when the visual is fully written and unobstructed.
   - Require `notesMarkdown` with inline (`$...$`) and block (`$$...$$`) LaTeX plus fenced code blocks, and `questions: [{ question, solution }]`.

3. **Parsing & Normalization**
   - Strip optional ````json` / ```` fences before `JSON.parse`.
   - Validate object shape and non-empty `sections` array.
   - Generate fallback UUID/unique IDs for sections, clamp `timestampSeconds >= 0`, fill missing `timestampLabel` via `formatTimestamp`, and sort chronologically.

4. **Error Mapping**
   - Empty API key: throw `MISSING_API_KEY_ERROR` so the sidebar can display an inline prompt directing the user to the toolbar popup.
   - `401`/`403`: invalid/unauthorized API key.
   - `429`: quota or rate limit exceeded.
   - `404` or private/unavailable message: inaccessible video or invalid model ID.
   - Malformed JSON or empty candidate text: human-readable retry guidance.
