# Live Notes and Faster Analysis

## Summary

This change makes lecture analysis feel fast and alive: notes now appear on screen as soon as each segment finishes, instead of only after the whole video is processed. Smaller chunks analysed in parallel also cut total wait time significantly for long lectures.

## Problem

1. **No feedback until 100%.** Sections were only rendered after the entire analysis (and screenshot capture) completed. On a 2–3 hour lecture, the user stared at a percentage for many minutes with no notes, even though early segments were already analysed.
2. **Chunks were large and few ran at once.** 20-minute chunks with a concurrency of 2 meant each request was heavy and total throughput was low.
3. **Deprecated model broke analysis.** Users who had selected `gemini-4-argon` now get "This model models/gemini-4-argon is no longer available to new users" from the API, with no automatic recovery.

## Changes

### `src/lib/gemini.ts`
| Constant | Before | After | Reason |
| --- | --- | --- | --- |
| `LONG_VIDEO_CHUNK_THRESHOLD_SECONDS` | `1800` (30 min) | `600` (10 min) | Videos over 10 minutes now benefit from chunking and live notes. |
| `DEFAULT_CHUNK_SECONDS` | `1200` (20 min) | `600` (10 min) | Smaller segments return faster, so first notes appear sooner. |
| `MAX_CHUNKS` | `16` | `36` | 10-minute chunks now cover lectures up to ~6 hours. |
| `CHUNK_CONCURRENCY` | `2` | `4` | More segments analysed in parallel, lower total time. |

- New optional `onPartial` callback in `AnalyzeLectureOptions`: called with the merged, de-duplicated sections so far every time a chunk completes.

### `src/background/index.ts`
- Forwards partial results to the sidebar as a new `PARTIAL` port event.
- Migrates a saved `gemini-4-argon` model setting to `gemini-4-carbon` automatically.

### `src/sidebar/SidebarApp.tsx`
- Handles `PARTIAL` events and renders the sections received so far immediately (sorted by timestamp), while remaining segments keep analysing in the background. The final result, including screenshots, replaces the partial view when complete.

### `src/popup/popup.tsx`
- Same `gemini-4-argon` → `gemini-4-carbon` migration for the settings UI.

### `src/lib/gemini.test.ts`
- Updated the chunking test for the new 10-minute chunk size (2 chunks for a 20-minute lecture, offsets `0s`/`600s`, relative timestamp shifted to `12:00`).

## Expected Impact

- First notes visible within roughly 1–2 minutes on long lectures, instead of after full completion.
- Total analysis time reduced by smaller chunks and higher parallelism.
- Users on the deprecated argon model recover automatically.
- Trade-off: more, smaller requests use somewhat more API quota; concurrency 4 may hit rate limits sooner on free-tier keys, in which case existing fallback/retry logic applies.

## Testing

- Full test suite passes: **42/42 tests** (`npm test`).
- `npx tsc --noEmit` passes with zero errors.
- `npm run build` succeeds.
