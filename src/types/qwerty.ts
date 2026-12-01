/**
 * Single source of truth for Qwerty domain types, settings, capture bridge,
 * and cross-context Chrome runtime messaging contracts.
 */

export interface QuestionItem {
  question: string;
  solution: string;
}

export interface LectureSection {
  id: string;
  timestampSeconds: number;
  /** Formatted player timestamp, e.g. "04:15" or "1:04:15". */
  timestampLabel: string;
  topic: string;
  /** Markdown content supporting inline ($...$) and block ($$...$$) LaTeX. */
  notesMarkdown: string;
  questions: QuestionItem[];
  /** Base64-encoded JPEG data URL (0.75 quality). */
  screenshotDataUrl?: string;
  isManualSnap?: boolean;
}

export interface LectureRecord {
  /** YouTube video ID primary key, e.g. "dQw4w9WgXcQ". */
  videoId: string;
  videoUrl: string;
  videoTitle: string;
  summary: string;
  sections: LectureSection[];
  /** Epoch milliseconds when the lecture was last saved or updated. */
  updatedAt: number;
}

export const QWERTY_MODEL_OPTIONS = [
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash (Recommended — Fast & Multimodal)"
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen (Deep Math & Long Lectures — Free/Paid)"
  },
  {
    id: "gemini-3.6-flash",
    label: "Gemini 3.6 Flash (Balanced Speed)"
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite (Ultra Fast / Low Cost)"
  },
  {
    id: "gemini-4-neon",
    label: "Gemini 4 Neon (Fast Frontier — Paid Tier)"
  },
  {
    id: "gemini-4-argon",
    label: "Gemini 4 Argon (Efficient Reasoning — Paid Tier)"
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon (Frontier Reasoning — Paid Tier)"
  }
] as const;

export type PresetGeminiModel = (typeof QWERTY_MODEL_OPTIONS)[number]["id"];

export const DEFAULT_MODEL: PresetGeminiModel = "gemini-3.8-flash";

export interface GeminiModelInfo {
  id: string;
  displayName: string;
}

export type ModelQuotaStatus =
  | "available"
  | "rate_limited"
  | "high_demand"
  | "tier_restricted"
  | "unavailable"
  | "invalid_key"
  | "error";

export interface ModelQuotaCheckResult {
  modelId: string;
  status: ModelQuotaStatus;
  httpStatus?: number;
  latencyMs?: number;
  summary: string;
  quotaMetric?: string;
  retryAfterSeconds?: number;
  checkedAt: number;
}

export interface QwertySettings {
  apiKey: string;
  model: PresetGeminiModel | (string & {});
  sidebarOpen?: boolean;
}

export interface CaptureFrameResult {
  dataUrl: string;
  timestampSeconds: number;
  timestampLabel: string;
}

export interface VideoChapter {
  timestampSeconds: number;
  timestampLabel: string;
  title: string;
}

/**
 * Decouples YouTube DOM/video capture implementation from the Shadow DOM sidebar UI.
 */
export interface CaptureBridge {
  getVideoId: () => string | null;
  seekVideoTo: (seconds: number) => void;
  captureCurrentFrame: () => Promise<CaptureFrameResult>;
  captureAllSections: (
    sections: LectureSection[],
    onProgress: (msg: string, pct: number) => void
  ) => Promise<LectureSection[]>;
  getVideoDurationSeconds?: () => number | null;
  getVideoChapters?: () => VideoChapter[];
}

/**
 * Discriminated union of all runtime messages sent across Qwerty extension contexts.
 */
export type ChromeMessage =
  | {
      type: "ANALYZE_VIDEO";
      videoUrl: string;
      videoTitle?: string;
      videoDurationSeconds?: number;
      chapters?: VideoChapter[];
    }
  | { type: "MANUAL_SNAP" }
  | { type: "TOGGLE_SIDEBAR"; open?: boolean }
  | { type: "OPEN_PDF_EXPORT"; videoId: string }
  | { type: "GET_LECTURE"; videoId: string }
  | { type: "SAVE_LECTURE"; lecture: LectureRecord }
  | { type: "DELETE_LECTURE"; videoId: string }
  | { type: "LIST_LECTURES" };

/**
 * Standard async response envelope returned by Chrome message listeners.
 */
export type MessageResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string };
