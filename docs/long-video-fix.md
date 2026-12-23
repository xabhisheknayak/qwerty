# Long Lecture Analysis Fix

## Summary

This change fixes analysis failures on long YouTube lectures (roughly 80 minutes and longer) by increasing the number of analysis chunks and extending the per-request timeout. No behaviour changes for short or medium-length videos.

## Problem

Long lectures failed or returned incomplete notes for two reasons:

1. **Chunk cap was too low.** Videos longer than 30 minutes are split into 20-minute chunks, but the chunk count was capped at 4 (`MAX_CHUNKS = 4`). For a 2–3 hour lecture, each chunk therefore grew to 30–45 minutes of video. Segments that large are much more likely to exceed the model's output limits, producing truncated JSON that then fails to parse.
2. **Request timeout was too short.** Each Gemini request timed out after 120 seconds (`DEFAULT_REQUEST_TIMEOUT_MS = 120_000`). Analysis of a long segment routinely takes longer than that, so requests were aborted before the model finished responding.

## Changes

File: `src/lib/gemini.ts`

| Constant | Before | After | Reason |
| --- | --- | --- | --- |
| `MAX_CHUNKS` | `4` | `16` | A 20-minute chunk size now covers lectures up to ~5 hours without any single segment growing beyond 20 minutes. |
| `DEFAULT_REQUEST_TIMEOUT_MS` | `120_000` (120s) | `300_000` (300s) | Long-segment analysis needs more time; 120s aborted otherwise healthy requests. |

Chunk size (`DEFAULT_CHUNK_SECONDS = 1200`), chunk concurrency (`CHUNK_CONCURRENCY = 2`), prompts, parsing, and all other behaviour are unchanged.

## Expected Impact

- Lectures up to ~5 hours are analysed in consistent 20-minute segments instead of a few oversized ones.
- Fewer truncated responses and JSON parse failures on long videos.
- Fewer timeout aborts on slow model responses.
- Trade-off: very long lectures now make more API requests (up to 16 instead of 4), so they use more of the user's Gemini quota. This only affects videos longer than ~80 minutes, which previously tended to fail anyway.

## Testing

- Full test suite passes: **42/42 tests** (`npm test`), including the existing long-video chunking tests in `src/lib/gemini.test.ts`.
- No test changes were required, because chunk size and chunking behaviour for videos up to 80 minutes are unchanged.
