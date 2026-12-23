import {
  DEFAULT_MODEL,
  type GeminiModelInfo,
  type LectureRecord,
  type LectureSection,
  type ModelQuotaCheckResult,
  type QuestionItem,
  type VideoChapter
} from "../types/qwerty";
import { formatTimestamp } from "./time";

export const MISSING_API_KEY_ERROR =
  "MISSING_API_KEY: Please add your Gemini API key in the Qwerty toolbar popup before generating notes.";

const DEFAULT_FALLBACK_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite"
] as const;

const RETRYABLE_HTTP_STATUSES = new Set([500, 502, 503, 504]);
const NON_LECTURE_MODEL_PATTERN =
  /(embedding|imagen|veo|aqa|tts|robotics|computer-use|native-audio|dialog|bisect)/i;

const PRE_TRANSITION_OFFSET_SECONDS = 0.5;
const LONG_VIDEO_CHUNK_THRESHOLD_SECONDS = 600;
const DEFAULT_CHUNK_SECONDS = 600;
const MAX_CHUNKS = 36;
const CHUNK_CONCURRENCY = 4;
const DEFAULT_REQUEST_TIMEOUT_MS = 300_000;
const MAX_DISCOVERED_FALLBACK_MODELS = 2;

const LECTURE_ANALYSIS_PROMPT = `You are an expert academic note-taker and textbook author analyzing a YouTube lecture video.
Watch the lecture carefully and produce comprehensive, self-contained study notes with accurately matched visual screenshot timestamps so a student can master the material from these notes and screenshots WITHOUT watching the video.

CRITICAL TIMESTAMP & SCREENSHOT TIMING RULES (Zero Drift, Exact Visual Match):
- Format EVERY timestamp strictly as "MM:SS" (e.g. "04:15") or "H:MM:SS" (e.g. "1:05:10" for videos >= 1 hour) matching the YouTube video player clock directly. NEVER convert timestamps to raw decimal seconds (never write 255 instead of "04:15").
- Follow strict base-60 clock math: seconds must always be 00–59 (e.g. after 01:59 comes 02:00, NEVER 01:60 or 01:100).
- Cross-reference both the visual frames (slide changes, board writing, code updates) and the spoken dialogue so timestamps are monotonically increasing and have ZERO progressive drift.
- For EVERY topic or visual step, report:
  1. "topicStartTime": exact "MM:SS" when this topic/slide/board begins.
  2. "topicEndTime": exact "MM:SS" when the teacher finishes this topic or transitions/clears the board.
  3. "screenshotTime": the EXACT "MM:SS" (strictly inside [topicStartTime, topicEndTime]) when the teacher's completed visual for THIS topic (full whiteboard/chalkboard notes, complete slide, diagram, code, or worked example) is 100% written, sharpest, and completely unobstructed—ideally 2 to 5 seconds BEFORE the teacher erases the board, scrolls away, switches slides, or cuts back to a talking-head camera.
- NEVER pick "screenshotTime" while the board is still blank/incomplete, during a transition/fade, after the board has been cleared, or on a talking-head frame when a visual slide/board/code frame exists inside [topicStartTime, topicEndTime].
- If a single topic uses multiple distinct slides, board pages, diagrams, code screens, or worked examples, split it into separate sections—one per distinct visual screen—so EVERY key visual has its own accurately matched screenshot and detailed notes.

DETAILED SELF-CONTAINED NOTES RULE (High-Signal, Dense & Complete — No Need to Watch the Video):
- Write crisp, information-dense, textbook-quality notes—avoid fluff or repetition—so every concept, intuition, definition, theorem, formula, derivation step, code snippet, visual walkthrough, edge case, and takeaway is captured cleanly:
  - Explain what is shown in the captured screenshot (board/slide/diagram/code) and how it connects to the teacher's verbal explanation.
  - Render all equations in LaTeX ($...$ inline, $$...$$ block), defining every variable/condition and showing key intermediate derivation steps.
  - Include runnable fenced code blocks (with language tag) for any code shown, noting inputs, outputs, and complexity.
  - Highlight caveats, common mistakes, and exam/interview insights mentioned by the instructor.

Return ONLY valid JSON matching this exact shape:
{
  "videoTitle": "Concise descriptive title of the lecture",
  "summary": "3-5 sentence comprehensive executive summary covering the lecture's learning goals, key concepts, and main takeaways",
  "sections": [
    {
      "topicStartTime": "00:12",
      "topicEndTime": "02:05",
      "screenshotTime": "01:58",
      "topic": "Descriptive name of the specific topic or visual segment",
      "notesMarkdown": "Comprehensive, self-contained Markdown study notes covering everything taught visually and verbally in this segment, including visual walkthrough, definitions, derivations with LaTeX ($...$ / $$...$$), code blocks, and caveats.",
      "questions": [
        {
          "question": "Complete problem statement or question posed/solved by the instructor during this topic (empty array [] if none)",
          "solution": "Complete, step-by-step solution showing every intermediate calculation/reasoning step with LaTeX math"
        }
      ]
    }
  ]
}

Rules:
- Cover 100% of the lecture segment chronologically—never skip a topic, subtopic, board page, slide, diagram, or solved example.
- Always set "topicStartTime", "topicEndTime", and "screenshotTime" as "MM:SS" (or "H:MM:SS") verified directly against the video timeline.
- Never invent timestamps beyond the video's duration.
- Order sections chronologically.
- Ensure every solved example, exercise, or walkthrough appears in that section's "questions" array with full steps.
- Output strictly valid RFC 8259 JSON: escape all backslashes inside strings (e.g. "\\\\frac", "\\\\alpha"), double quotes (\\"), and newlines (\\n), with no trailing commas or text outside the JSON object.`;

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiErrorDetail {
  "@type"?: string;
  retryDelay?: string;
  violations?: Array<{
    quotaMetric?: string;
    quotaId?: string;
    quotaValue?: string;
  }>;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: GeminiErrorDetail[];
  };
}

interface GeminiModelsListResponse {
  models?: Array<{
    name?: string;
    displayName?: string;
    supportedGenerationMethods?: string[];
  }>;
  error?: {
    code?: number;
    message?: string;
  };
}

export interface AnalyzeLectureOptions {
  /** Overrides fallback models tried if the active model is unavailable or overloaded. */
  fallbackModels?: string[];
  /** Number of retries per model on transient 5xx/network errors (default: 1). */
  maxRetriesPerModel?: number;
  /** Optional delay override (in ms) for deterministic testing. */
  retryDelayMs?: (attempt: number) => number;
  /** Whether to query /v1beta/models if all preset candidates fail (default: true). */
  discoverModelsOnFailure?: boolean;
  /** Ground-truth video duration in seconds from the YouTube player, used to anchor & chunk long lectures. */
  videoDurationSeconds?: number;
  /** Ground-truth YouTube chapter markers extracted from the watch page DOM. */
  chapters?: VideoChapter[];
  /** Optional progress callback for streaming status updates during long analyses. */
  onProgress?: (msg: string, pct: number) => void;
  /** Called with merged sections so far each time a chunk finishes (live notes). */
  onPartial?: (partial: Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">) => void;
  /** Optional AbortSignal to cancel in-flight requests if the user navigates away. */
  signal?: AbortSignal;
  /** Per-request timeout in ms (default: 90000). */
  requestTimeoutMs?: number;
}

function createSectionId(index: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sec-${Date.now()}-${index}`;
}

const VALID_JSON_ESCAPES = new Set(["\"", "\\", "/", "b", "f", "n", "r", "t"]);

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function extractBalancedJsonObjects(text: string): string[] {
  const results: string[] = [];
  let inString = false;
  let escapeNext = false;
  let depth = 0;
  let startIdx = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;

    if (inString) {
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === "\\") {
        escapeNext = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }

    if (ch === "\"") {
      inString = true;
      continue;
    }

    if (ch === "{") {
      if (depth === 0) {
        startIdx = i;
      }
      depth++;
    } else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && startIdx !== -1) {
        results.push(text.slice(startIdx, i + 1));
        startIdx = -1;
      }
    }
  }

  return results;
}

function isLikelyInternalQuote(
  input: string,
  quoteIdx: number,
  stringIsKey: boolean,
  containerStack: Array<"object" | "array">
): boolean {
  let nextIdx = quoteIdx + 1;
  while (nextIdx < input.length && /\s/.test(input[nextIdx]!)) {
    nextIdx++;
  }
  if (nextIdx >= input.length) {
    return false;
  }

  const next = input[nextIdx]!;
  if (stringIsKey) {
    return next !== ":";
  }

  if (next !== "," && next !== "}" && next !== "]") {
    return true;
  }

  if (next === ",") {
    let afterComma = nextIdx + 1;
    while (afterComma < input.length && /\s/.test(input[afterComma]!)) {
      afterComma++;
    }
    if (afterComma >= input.length) {
      return false;
    }
    const after = input[afterComma]!;
    const parent = containerStack[containerStack.length - 1];
    if (parent === "object") {
      return after !== "\"" && after !== "}";
    }
    if (parent === "array") {
      return !/^["{\[\]\-0-9tfn]$/.test(after);
    }
  }

  return false;
}

/**
 * Repairs common LLM JSON formatting mistakes (unescaped LaTeX backslashes,
 * raw control characters inside strings, trailing commas, JS comments, and
 * optionally unescaped internal double quotes) without altering valid JSON.
 */
function repairMalformedJson(input: string, escapeInternalQuotes = false): string {
  const firstBrace = input.indexOf("{");
  const source = firstBrace > 0 ? input.slice(firstBrace) : input;

  const out: string[] = [];
  const containerStack: Array<"object" | "array"> = [];
  let inString = false;
  let stringIsKey = false;
  let lastNonWsOutside = "";

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;

    if (inString) {
      if (ch === "\\") {
        const next = source[i + 1];
        if (next === undefined) {
          continue;
        }
        if (VALID_JSON_ESCAPES.has(next)) {
          out.push("\\", next);
          i++;
          continue;
        }
        if (next === "u" && /^[0-9a-fA-F]{4}$/.test(source.slice(i + 2, i + 6))) {
          out.push(source.slice(i, i + 6));
          i += 5;
          continue;
        }
        // Double-escape invalid JSON escapes such as LaTeX \alpha, \lambda, \{, \uparrow.
        out.push("\\\\", next);
        i++;
        continue;
      }

      if (ch === "\"") {
        if (
          escapeInternalQuotes &&
          isLikelyInternalQuote(source, i, stringIsKey, containerStack)
        ) {
          out.push("\\\"");
          continue;
        }
        out.push("\"");
        inString = false;
        lastNonWsOutside = "\"";
        continue;
      }

      if (ch === "\n") {
        out.push("\\n");
        continue;
      }
      if (ch === "\r") {
        out.push("\\r");
        continue;
      }
      if (ch === "\t") {
        out.push("\\t");
        continue;
      }
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        out.push(`\\u${code.toString(16).padStart(4, "0")}`);
        continue;
      }

      out.push(ch);
      continue;
    }

    if (ch === "/" && source[i + 1] === "/") {
      const nl = source.indexOf("\n", i + 2);
      if (nl === -1) break;
      i = nl - 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      if (close === -1) break;
      i = close + 1;
      continue;
    }

    if (ch === ",") {
      let lookahead = i + 1;
      while (lookahead < source.length && /\s/.test(source[lookahead]!)) {
        lookahead++;
      }
      if (source[lookahead] === "}" || source[lookahead] === "]") {
        continue;
      }
    }

    if (ch === "\"") {
      stringIsKey =
        containerStack[containerStack.length - 1] === "object" &&
        (lastNonWsOutside === "{" || lastNonWsOutside === ",");
      inString = true;
      out.push("\"");
      continue;
    }

    if (ch === "{") {
      containerStack.push("object");
    } else if (ch === "[") {
      containerStack.push("array");
    } else if (ch === "}" || ch === "]") {
      containerStack.pop();
      out.push(ch);
      lastNonWsOutside = ch;
      if (containerStack.length === 0) {
        break;
      }
      continue;
    }

    if (!/\s/.test(ch)) {
      lastNonWsOutside = ch;
    }
    out.push(ch);
  }

  return out.join("");
}

function salvageTruncatedLectureJson(repaired: string): unknown | null {
  const sectionsKeyMatch = /"sections"\s*:\s*\[/.exec(repaired);
  if (!sectionsKeyMatch) return null;

  const arrayStart = sectionsKeyMatch.index + sectionsKeyMatch[0].length - 1;
  let inString = false;
  let escapeNext = false;
  let braceDepth = 0;
  let bracketDepth = 1;
  let lastCompleteSectionEnd = -1;

  for (let i = arrayStart + 1; i < repaired.length; i++) {
    const ch = repaired[i]!;

    if (inString) {
      if (escapeNext) {
        escapeNext = false;
      } else if (ch === "\\") {
        escapeNext = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }

    if (ch === "\"") {
      inString = true;
      continue;
    }

    if (ch === "{") {
      braceDepth++;
    } else if (ch === "}") {
      if (braceDepth > 0) {
        braceDepth--;
        if (braceDepth === 0 && bracketDepth === 1) {
          lastCompleteSectionEnd = i;
        }
      }
    } else if (ch === "[") {
      bracketDepth++;
    } else if (ch === "]") {
      bracketDepth--;
      if (bracketDepth === 0) {
        break;
      }
    }
  }

  if (lastCompleteSectionEnd === -1) {
    return null;
  }

  const candidate = `${repaired.slice(0, lastCompleteSectionEnd + 1)}]}`;
  try {
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Array.isArray(parsed.sections) &&
      parsed.sections.length > 0
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function parseJsonCandidate(candidate: string): unknown | undefined {
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

function hasSectionsArray(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Array.isArray((value as Record<string, unknown>).sections)
  );
}

function tryParseLectureJson(rawText: string): unknown {
  const cleaned = stripJsonFences(rawText);
  const candidateList = [
    cleaned,
    ...extractBalancedJsonObjects(rawText),
    ...extractBalancedJsonObjects(cleaned)
  ];

  const firstBrace = cleaned.indexOf("{");
  if (firstBrace > 0) {
    candidateList.push(cleaned.slice(firstBrace));
  }

  const candidates = Array.from(new Set(candidateList.filter(Boolean)));
  let fallbackParsed: unknown | undefined;

  const accept = (parsed: unknown): unknown | undefined => {
    if (parsed === undefined) return undefined;
    if (hasSectionsArray(parsed)) return parsed;
    if (fallbackParsed === undefined) {
      fallbackParsed = parsed;
    }
    return undefined;
  };

  for (const candidate of candidates) {
    const match = accept(parseJsonCandidate(candidate));
    if (match !== undefined) return match;
  }

  const repairedCandidates: string[] = [];
  for (const candidate of candidates) {
    const repaired = repairMalformedJson(candidate, false);
    repairedCandidates.push(repaired);
    const match = accept(parseJsonCandidate(repaired));
    if (match !== undefined) return match;
  }

  for (const candidate of candidates) {
    const repairedWithQuotes = repairMalformedJson(candidate, true);
    repairedCandidates.push(repairedWithQuotes);
    const match = accept(parseJsonCandidate(repairedWithQuotes));
    if (match !== undefined) return match;
  }

  for (const repaired of repairedCandidates) {
    const salvaged = salvageTruncatedLectureJson(repaired);
    if (salvaged !== null) return salvaged;
  }

  if (fallbackParsed !== undefined) {
    return fallbackParsed;
  }

  throw new Error("MALFORMED_JSON");
}

function normalizeQuestions(raw: unknown): QuestionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => ({
      question: String(item.question ?? "").trim(),
      solution: String(item.solution ?? "").trim()
    }))
    .filter((item) => item.question.length > 0 || item.solution.length > 0);
}

function parseTimestampValue(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim().replace(/^\[|\]$/g, "").trim();
  if (!trimmed) return null;

  const numericStr = trimmed.replace(/s$/i, "");
  if (/^\d+(?:\.\d+)?$/.test(numericStr)) {
    const val = Number(numericStr);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const clockMatch = trimmed.match(/(\d+(?::\d+){1,2}(?:\.\d+)?)/);
  if (clockMatch) {
    const parts = clockMatch[1]!.split(":").map((p) => Number(p));
    if (parts.every((n) => Number.isFinite(n) && n >= 0)) {
      if (parts.length === 2) {
        return parts[0]! * 60 + parts[1]!;
      }
      if (parts.length === 3) {
        return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
      }
    }
  }

  return null;
}

function resolveSectionCaptureTimestamp(sec: Record<string, unknown>): {
  timestampSeconds: number;
  derivedFromTopicEnd: boolean;
} {
  const startSeconds = parseTimestampValue(
    sec.topicStartTime ??
      sec.topicStartTimestamp ??
      sec.topicStartSeconds ??
      sec.startTime ??
      sec.startSeconds
  );
  const endSeconds = parseTimestampValue(
    sec.topicEndTime ??
      sec.topicEndTimestamp ??
      sec.topicEndSeconds ??
      sec.endTime ??
      sec.endSeconds
  );
  const shotSeconds = parseTimestampValue(
    sec.screenshotTime ??
      sec.screenshotTimestamp ??
      sec.screenshotSeconds ??
      sec.captureTime ??
      sec.captureSeconds ??
      sec.bestFrameTime ??
      sec.bestFrameSeconds
  );

  if (shotSeconds !== null) {
    let resolved = shotSeconds;
    if (startSeconds !== null && resolved < startSeconds) {
      resolved = startSeconds;
    }
    if (endSeconds !== null && endSeconds > 0 && resolved > endSeconds) {
      const safeEnd = Math.max(0, endSeconds - PRE_TRANSITION_OFFSET_SECONDS);
      resolved = startSeconds !== null ? Math.max(startSeconds, safeEnd) : safeEnd;
    }
    return {
      timestampSeconds: Number(Math.max(0, resolved).toFixed(2)),
      derivedFromTopicEnd: true
    };
  }

  if (endSeconds !== null) {
    const timestampSeconds = Math.max(
      0,
      Number((endSeconds - PRE_TRANSITION_OFFSET_SECONDS).toFixed(2))
    );
    return { timestampSeconds, derivedFromTopicEnd: true };
  }

  const rawSeconds =
    parseTimestampValue(sec.timestamp ?? sec.timestampLabel ?? sec.timestampSeconds) ?? 0;
  return {
    timestampSeconds: Number(Math.max(0, rawSeconds).toFixed(2)),
    derivedFromTopicEnd: false
  };
}

/**
 * Validates and normalizes Gemini's raw JSON text into Qwerty's lecture payload.
 */
export function parseGeminiLectureResponse(
  rawText: string,
  maxDurationSeconds?: number
): Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt"> {
  const cleaned = stripJsonFences(rawText);
  if (!cleaned) {
    throw new Error("Gemini returned an empty response. Please try again.");
  }

  let parsed: unknown;
  try {
    parsed = tryParseLectureJson(rawText);
  } catch {
    throw new Error(
      "Gemini returned malformed JSON that could not be parsed into lecture sections."
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Gemini response JSON did not match the expected lecture object format.");
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.sections) || record.sections.length === 0) {
    throw new Error("Gemini did not detect any lecture sections in this video.");
  }

  const hasMaxDuration =
    typeof maxDurationSeconds === "number" &&
    Number.isFinite(maxDurationSeconds) &&
    maxDurationSeconds > 1;
  const upperLimit = hasMaxDuration
    ? Math.max(0, Number((maxDurationSeconds! - PRE_TRANSITION_OFFSET_SECONDS).toFixed(2)))
    : null;

  const sections: LectureSection[] = record.sections
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((sec, idx) => {
      const { timestampSeconds: rawTs, derivedFromTopicEnd } =
        resolveSectionCaptureTimestamp(sec);
      const wasClamped = upperLimit !== null && rawTs > upperLimit;
      const timestampSeconds = wasClamped ? upperLimit! : rawTs;
      const providedLabel =
        typeof sec.timestampLabel === "string" ? sec.timestampLabel.trim() : "";

      return {
        id: typeof sec.id === "string" && sec.id.trim() ? sec.id.trim() : createSectionId(idx),
        timestampSeconds,
        timestampLabel:
          derivedFromTopicEnd || wasClamped
            ? formatTimestamp(timestampSeconds)
            : providedLabel || formatTimestamp(timestampSeconds),
        topic: String(sec.topic ?? `Section ${idx + 1}`).trim() || `Section ${idx + 1}`,
        notesMarkdown: String(sec.notesMarkdown ?? "").trim(),
        questions: normalizeQuestions(sec.questions)
      };
    })
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds);

  return {
    videoTitle: String(record.videoTitle ?? "Untitled Lecture").trim() || "Untitled Lecture",
    summary: String(record.summary ?? "").trim(),
    sections
  };
}

function normalizeModelId(model: string): string {
  return model.trim().replace(/^models\//i, "");
}

function isLegacySamplingModel(modelId: string): boolean {
  return /^gemini-(?:1|2)(?:\.|-)/i.test(modelId);
}

function isGemini4Model(modelId: string): boolean {
  return /^gemini-4(?:\.|-|$)/i.test(modelId);
}

/**
 * Builds version-compatible generationConfig for Gemini 2.x, 3.x, and 4.x models.
 * Gemini 3.5 Flash-Lite, 3.6+, and Gemini 4 deprecate/reject custom `temperature`.
 */
export function buildGenerationConfig(
  modelId: string,
  minimal = false
): Record<string, unknown> {
  const config: Record<string, unknown> = {
    responseMimeType: "application/json"
  };

  if (minimal) {
    return config;
  }

  if (isLegacySamplingModel(modelId)) {
    config.temperature = 0.2;
  }

  if (isGemini4Model(modelId)) {
    config.thinkingConfig = {
      thinkingLevel: "low",
      includeThoughts: false
    };
  }

  return config;
}

function extractAnswerTextVariants(parts: GeminiPart[] | undefined): string[] {
  if (!Array.isArray(parts) || parts.length === 0) return [];
  const texts = parts
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .filter((text) => text.length > 0);
  if (texts.length === 0) return [];

  const directJoined = texts.join("").trim();
  const newlineJoined = texts.join("\n").trim();
  return Array.from(new Set([directJoined, newlineJoined].filter(Boolean)));
}

function isInvalidApiKeyError(status: number, apiMessage: string): boolean {
  return (
    status === 401 ||
    /api key not valid|api_key_invalid|invalid api key/i.test(apiMessage) ||
    (status === 403 && !/tier|billing|model|access|quota|paid|free/i.test(apiMessage))
  );
}

function isVideoAccessError(status: number, apiMessage: string): boolean {
  if (status !== 400 && status !== 404) return false;
  if (/model/i.test(apiMessage)) return false;
  return /video|youtube|private|inaccessible|unavailable/i.test(apiMessage);
}

function isConfigCompatibilityError(status: number, apiMessage: string): boolean {
  return (
    status === 400 &&
    /temperature|top_p|top_k|thinking|generationConfig|unknown name|not supported for this model/i.test(
      apiMessage
    )
  );
}

function isModelFallbackEligible(status: number, apiMessage: string): boolean {
  if (isInvalidApiKeyError(status, apiMessage) || isVideoAccessError(status, apiMessage)) {
    return false;
  }
  return (
    RETRYABLE_HTTP_STATUSES.has(status) ||
    status === 429 ||
    status === 404 ||
    status === 403 ||
    status === 400
  );
}

function mapGeminiHttpError(
  status: number,
  body: GeminiApiResponse | null,
  modelId?: string
): string {
  const apiMessage = body?.error?.message?.trim() ?? "";

  if (isInvalidApiKeyError(status, apiMessage)) {
    return "Invalid or unauthorized Gemini API key. Check your key in the Qwerty toolbar popup.";
  }
  if (status === 403) {
    return `Selected Gemini model${modelId ? ` (${modelId})` : ""} is not enabled for your API tier${apiMessage ? `: ${apiMessage}` : ". Choose a free-tier model like Gemini 3.8 Flash or Gemini 4 Hydrogen in Qwerty Settings."}`;
  }
  if (status === 503 || status === 500 || status === 502 || status === 504) {
    return `Gemini servers are temporarily overloaded (HTTP ${status})${apiMessage ? `: ${apiMessage}` : ". Please try again shortly."}`;
  }
  if (status === 429) {
    return "Gemini API rate limit or quota exceeded. Wait a moment or switch to Gemini 3.8 Flash.";
  }
  if (isVideoAccessError(status, apiMessage)) {
    return `Unable to access video or selected Gemini model${apiMessage ? `: ${apiMessage}` : ". Ensure the YouTube video is public and your model ID in Qwerty Settings is valid (e.g. gemini-3.8-flash)."}`;
  }
  if (status === 404) {
    return `Unable to access video or selected Gemini model${apiMessage ? `: ${apiMessage}` : ". Ensure the YouTube video is public and your model ID in Qwerty Settings is valid (e.g. gemini-3.8-flash)."}`;
  }
  if (status === 400) {
    return `Gemini rejected the request${apiMessage ? `: ${apiMessage}` : ". Ensure this is a public YouTube lecture URL."}`;
  }
  return `Gemini API error (HTTP ${status})${apiMessage ? `: ${apiMessage}` : "."}`;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultRetryDelayMs(attempt: number): number {
  const base = 1000 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

function scoreModelForSorting(id: string): number {
  const versionMatch = id.match(/^gemini-(\d+)(?:\.(\d+))?/i);
  const major = versionMatch ? Number(versionMatch[1]) : 0;
  const minor = versionMatch && versionMatch[2] ? Number(versionMatch[2]) : 0;
  let tierScore = 0;
  if (/hydrogen/i.test(id)) tierScore = 50;
  else if (/flash-lite/i.test(id)) tierScore = 30;
  else if (/flash/i.test(id)) tierScore = 45;
  else if (/neon/i.test(id)) tierScore = 40;
  else if (/argon/i.test(id)) tierScore = 35;
  else if (/pro/i.test(id)) tierScore = 25;
  else if (/carbon/i.test(id)) tierScore = 20;
  return major * 1000 + minor * 100 + tierScore;
}

/**
 * Queries Google Gemini's v1beta/models endpoint to discover models enabled for this API key.
 */
export async function listAvailableGeminiModels(
  apiKey: string
): Promise<GeminiModelInfo[]> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error(MISSING_API_KEY_ERROR);
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}&pageSize=100`;
  let response: Response;
  try {
    response = await fetch(endpoint, { method: "GET" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch available Gemini models: ${msg}`);
  }

  if (!response) {
    throw new Error("Unable to fetch available Gemini models.");
  }

  let body: GeminiModelsListResponse | null = null;
  try {
    body = (await response.json()) as GeminiModelsListResponse;
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new Error(mapGeminiHttpError(response.status, body as GeminiApiResponse | null));
  }

  const models = (body?.models ?? [])
    .filter((entry) => {
      const name = entry.name ?? "";
      const methods = entry.supportedGenerationMethods ?? [];
      return (
        /^models\/gemini-/i.test(name) &&
        methods.includes("generateContent") &&
        !NON_LECTURE_MODEL_PATTERN.test(name)
      );
    })
    .map((entry) => {
      const id = normalizeModelId(entry.name ?? "");
      return {
        id,
        displayName: entry.displayName?.trim() || id
      };
    })
    .filter((entry) => entry.id.length > 0);

  const unique = new Map<string, GeminiModelInfo>();
  for (const item of models) {
    if (!unique.has(item.id)) {
      unique.set(item.id, item);
    }
  }

  return Array.from(unique.values()).sort(
    (a, b) => scoreModelForSorting(b.id) - scoreModelForSorting(a.id)
  );
}

function parseRetryDelaySeconds(rawDelay: string | undefined): number | undefined {
  if (!rawDelay) return undefined;
  const match = rawDelay.trim().match(/^(\d+(?:\.\d+)?)s$/i);
  if (!match) return undefined;
  const seconds = Math.ceil(Number(match[1]));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

function extractQuotaDetails(body: GeminiApiResponse | null): {
  quotaMetric?: string;
  retryAfterSeconds?: number;
  isZeroQuota?: boolean;
} {
  const details = body?.error?.details;
  if (!Array.isArray(details)) return {};

  let quotaMetric: string | undefined;
  let retryAfterSeconds: number | undefined;
  let isZeroQuota = false;

  for (const detail of details) {
    if (Array.isArray(detail.violations) && detail.violations.length > 0) {
      const first = detail.violations[0];
      const rawMetric = first?.quotaMetric || first?.quotaId;
      if (rawMetric) {
        quotaMetric = rawMetric.replace(/^generativelanguage\.googleapis\.com\//i, "");
      }
      if (first?.quotaValue === "0") {
        isZeroQuota = true;
      }
    }
    const parsedDelay = parseRetryDelaySeconds(detail.retryDelay);
    if (parsedDelay !== undefined) {
      retryAfterSeconds = parsedDelay;
    }
  }

  return { quotaMetric, retryAfterSeconds, isZeroQuota };
}

async function sendQuotaProbe(
  trimmedKey: string,
  modelId: string,
  minimalConfig: boolean
): Promise<{ response: Response | null; body: GeminiApiResponse | null; networkError?: string }> {
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;
  const config = buildGenerationConfig(modelId, minimalConfig);
  config.maxOutputTokens = 8;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: "OK" }] }],
        generationConfig: config
      })
    });
  } catch (err) {
    return {
      response: null,
      body: null,
      networkError: err instanceof Error ? err.message : String(err)
    };
  }

  if (!response) {
    return { response: null, body: null };
  }

  let body: GeminiApiResponse | null = null;
  try {
    body = (await response.json()) as GeminiApiResponse;
  } catch {
    body = null;
  }

  if (!response.ok && !minimalConfig && isConfigCompatibilityError(response.status, body?.error?.message ?? "")) {
    return sendQuotaProbe(trimmedKey, modelId, true);
  }

  return { response, body };
}

/**
 * Probes a model with a minimal generateContent call to check live inference availability & quota.
 */
export async function checkModelQuota(
  apiKey: string,
  modelId: string
): Promise<ModelQuotaCheckResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error(MISSING_API_KEY_ERROR);
  }

  const normalizedModel = normalizeModelId(modelId) || DEFAULT_MODEL;
  const startedAt = Date.now();
  const { response, body, networkError } = await sendQuotaProbe(trimmedKey, normalizedModel, false);
  const latencyMs = Math.max(1, Date.now() - startedAt);
  const checkedAt = Date.now();

  if (networkError) {
    return {
      modelId: normalizedModel,
      status: "error",
      latencyMs,
      summary: `Network error: ${networkError}`,
      checkedAt
    };
  }

  if (!response) {
    return {
      modelId: normalizedModel,
      status: "error",
      latencyMs,
      summary: "No response received from Gemini API.",
      checkedAt
    };
  }

  if (response.ok) {
    return {
      modelId: normalizedModel,
      status: "available",
      httpStatus: response.status,
      latencyMs,
      summary: `Available (${latencyMs}ms)`,
      checkedAt
    };
  }

  const apiMessage = body?.error?.message?.trim() ?? "";
  const { quotaMetric, retryAfterSeconds, isZeroQuota } = extractQuotaDetails(body);

  if (isInvalidApiKeyError(response.status, apiMessage)) {
    return {
      modelId: normalizedModel,
      status: "invalid_key",
      httpStatus: response.status,
      latencyMs,
      summary: "Invalid or unauthorized API key",
      checkedAt
    };
  }

  if (response.status === 429) {
    const zeroLimitNote = isZeroQuota || /\blimit:\s*0\b/i.test(apiMessage);
    const summary = zeroLimitNote
      ? "Zero quota on your current tier (limit: 0)"
      : retryAfterSeconds
        ? `Quota / rate limit reached — retry in ${retryAfterSeconds}s`
        : "Quota or rate limit exceeded (429)";
    return {
      modelId: normalizedModel,
      status: "rate_limited",
      httpStatus: response.status,
      latencyMs,
      summary,
      quotaMetric,
      retryAfterSeconds,
      checkedAt
    };
  }

  if (response.status === 503 || response.status === 500 || response.status === 502 || response.status === 504) {
    return {
      modelId: normalizedModel,
      status: "high_demand",
      httpStatus: response.status,
      latencyMs,
      summary: `High demand / overloaded (HTTP ${response.status})`,
      checkedAt
    };
  }

  if (response.status === 403) {
    return {
      modelId: normalizedModel,
      status: "tier_restricted",
      httpStatus: response.status,
      latencyMs,
      summary: apiMessage || "Restricted on current API tier (403)",
      checkedAt
    };
  }

  if (response.status === 404) {
    return {
      modelId: normalizedModel,
      status: "unavailable",
      httpStatus: response.status,
      latencyMs,
      summary: apiMessage || "Model not found or unsupported (404)",
      checkedAt
    };
  }

  return {
    modelId: normalizedModel,
    status: "error",
    httpStatus: response.status,
    latencyMs,
    summary: apiMessage || `HTTP ${response.status}`,
    checkedAt
  };
}

/**
 * Probes multiple Gemini models in small batches to report live inference availability & quota.
 */
export async function checkAllModelsQuota(
  apiKey: string,
  modelIds: string[]
): Promise<ModelQuotaCheckResult[]> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error(MISSING_API_KEY_ERROR);
  }

  const uniqueIds = Array.from(
    new Set(modelIds.map(normalizeModelId).filter(Boolean))
  );
  if (uniqueIds.length === 0) return [];

  const results: ModelQuotaCheckResult[] = [];
  const batchSize = 3;

  for (let i = 0; i < uniqueIds.length; i += batchSize) {
    const batch = uniqueIds.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map((id) => checkModelQuota(trimmedKey, id))
    );
    results.push(...batchResults);
    if (batchResults.some((item) => item.status === "invalid_key")) {
      break;
    }
  }

  return results;
}

interface SingleAttemptResult {
  kind: "success";
  lecture: Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">;
}

interface SingleAttemptError {
  kind: "error";
  status: number;
  apiMessage: string;
  mappedError: string;
  retryable: boolean;
  fallbackEligible: boolean;
  emptyFetchResponse?: boolean;
  videoMetadataUnsupported?: boolean;
}

interface VideoSegmentRequest {
  videoDurationSeconds?: number;
  chapters?: VideoChapter[];
  chunkStartSeconds?: number;
  chunkEndSeconds?: number;
}

function buildAnalysisPrompt(segment: VideoSegmentRequest): string {
  const parts: string[] = [LECTURE_ANALYSIS_PROMPT];
  const duration = segment.videoDurationSeconds;
  const hasDuration =
    typeof duration === "number" && Number.isFinite(duration) && duration > 0;

  if (hasDuration) {
    parts.push(
      `\nGROUND-TRUTH VIDEO DURATION: Total lecture length is ${formatTimestamp(duration!)} (${Math.round(duration!)} seconds). Every timestamp MUST fall between 00:00 and ${formatTimestamp(duration!)}.`
    );
  }

  const allChapters = segment.chapters ?? [];
  const relevantChapters =
    segment.chunkStartSeconds !== undefined && segment.chunkEndSeconds !== undefined
      ? allChapters.filter(
          (ch) =>
            ch.timestampSeconds >= segment.chunkStartSeconds! - 30 &&
            ch.timestampSeconds <= segment.chunkEndSeconds! + 30
        )
      : allChapters;

  if (relevantChapters.length > 0) {
    const chapterLines = relevantChapters
      .slice(0, 40)
      .map((ch) => `- ${ch.timestampLabel} — ${ch.title}`);
    parts.push(
      `\nGROUND-TRUTH YOUTUBE CHAPTER ANCHORS (verified from the YouTube player — anchor your timeline to these exact timestamps to eliminate drift):\n${chapterLines.join("\n")}`
    );
  }

  if (
    segment.chunkStartSeconds !== undefined &&
    segment.chunkEndSeconds !== undefined
  ) {
    const startLabel = formatTimestamp(segment.chunkStartSeconds);
    const endLabel = formatTimestamp(segment.chunkEndSeconds);
    parts.push(
      `\nSEGMENT WINDOW: Analyze ONLY the lecture window from ${startLabel} to ${endLabel}. Output ALL timestamps ("topicStartTime", "topicEndTime", "screenshotTime") on the FULL ORIGINAL VIDEO TIMELINE (${startLabel} through ${endLabel}).`
    );
  }

  return parts.join("\n");
}

function isVideoMetadataError(status: number, apiMessage: string): boolean {
  return (
    status === 400 &&
    /video_metadata|videoMetadata|start_offset|startOffset|end_offset|endOffset/i.test(
      apiMessage
    )
  );
}

async function requestGenerateContent(
  trimmedUrl: string,
  trimmedKey: string,
  modelId: string,
  minimalConfig: boolean,
  segment: VideoSegmentRequest = {},
  signal?: AbortSignal,
  requestTimeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS
): Promise<SingleAttemptResult | SingleAttemptError> {
  if (signal?.aborted) {
    throw new Error("Lecture analysis was cancelled.");
  }

  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

  const videoPart: Record<string, unknown> = {
    file_data: { file_uri: trimmedUrl }
  };
  if (
    segment.chunkStartSeconds !== undefined &&
    segment.chunkEndSeconds !== undefined
  ) {
    videoPart.video_metadata = {
      start_offset: `${Math.max(0, Math.floor(segment.chunkStartSeconds))}s`,
      end_offset: `${Math.ceil(segment.chunkEndSeconds)}s`
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(5_000, requestTimeoutMs));

  const onParentAbort = () => controller.abort();
  signal?.addEventListener("abort", onParentAbort, { once: true });

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      kind: "error",
      status: 0,
      apiMessage: "Offline",
      mappedError:
        "You appear to be offline. Reconnect to the internet and try again.",
      retryable: false,
      fallbackEligible: false
    };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [videoPart, { text: buildAnalysisPrompt(segment) }]
          }
        ],
        generationConfig: buildGenerationConfig(modelId, minimalConfig)
      })
    });
  } catch (err) {
    if (signal?.aborted) {
      throw new Error("Lecture analysis was cancelled.");
    }
    const msg = timedOut
      ? `Request timed out after ${Math.round(requestTimeoutMs / 1000)}s`
      : err instanceof Error
        ? err.message
        : String(err);
    return {
      kind: "error",
      status: timedOut ? 504 : 0,
      apiMessage: msg,
      mappedError: `Network request to Gemini failed: ${msg}. Ensure generativelanguage.googleapis.com is reachable (no VPN/firewall/adblock blocking it) and try again.`,
      retryable: true,
      fallbackEligible: true
    };
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onParentAbort);
  }

  if (!response) {
    return {
      kind: "error",
      status: 0,
      apiMessage: "",
      mappedError: "No response received from Gemini API.",
      retryable: false,
      fallbackEligible: false,
      emptyFetchResponse: true
    };
  }

  let body: GeminiApiResponse | null = null;
  try {
    body = (await response.json()) as GeminiApiResponse;
  } catch {
    body = null;
  }

  if (!response.ok) {
    const apiMessage = body?.error?.message?.trim() ?? "";
    if (
      segment.chunkStartSeconds !== undefined &&
      isVideoMetadataError(response.status, apiMessage)
    ) {
      return {
        kind: "error",
        status: response.status,
        apiMessage,
        mappedError: mapGeminiHttpError(response.status, body, modelId),
        retryable: false,
        fallbackEligible: false,
        videoMetadataUnsupported: true
      };
    }
    if (!minimalConfig && isConfigCompatibilityError(response.status, apiMessage)) {
      return requestGenerateContent(
        trimmedUrl,
        trimmedKey,
        modelId,
        true,
        segment,
        signal,
        requestTimeoutMs
      );
    }
    return {
      kind: "error",
      status: response.status,
      apiMessage,
      mappedError: mapGeminiHttpError(response.status, body, modelId),
      retryable: RETRYABLE_HTTP_STATUSES.has(response.status),
      fallbackEligible: isModelFallbackEligible(response.status, apiMessage)
    };
  }

  const candidate = body?.candidates?.[0];
  const rawVariants = extractAnswerTextVariants(candidate?.content?.parts);

  if (rawVariants.length === 0) {
    const reason = candidate?.finishReason ? ` (reason: ${candidate.finishReason})` : "";
    return {
      kind: "error",
      status: 200,
      apiMessage: "",
      mappedError: `Gemini returned no text output for this video${reason}.`,
      retryable: false,
      fallbackEligible: true
    };
  }

  let lastParseError: unknown = null;
  for (const variant of rawVariants) {
    try {
      return {
        kind: "success",
        lecture: parseGeminiLectureResponse(variant, segment.videoDurationSeconds)
      };
    } catch (err) {
      lastParseError = err;
    }
  }

  const baseMsg =
    lastParseError instanceof Error
      ? lastParseError.message
      : "Gemini returned malformed JSON that could not be parsed into lecture sections.";
  const reason =
    candidate?.finishReason && candidate.finishReason !== "STOP"
      ? ` (finishReason: ${candidate.finishReason})`
      : "";
  return {
    kind: "error",
    status: 200,
    apiMessage: baseMsg,
    mappedError: `${baseMsg}${reason}`,
    retryable: true,
    fallbackEligible: true
  };
}

function buildVideoChunks(
  totalDurationSeconds: number
): Array<{ startSeconds: number; endSeconds: number }> {
  const chunkCount = Math.min(
    MAX_CHUNKS,
    Math.max(1, Math.ceil(totalDurationSeconds / DEFAULT_CHUNK_SECONDS))
  );
  const evenChunkSize = Math.ceil(totalDurationSeconds / chunkCount);

  const chunks: Array<{ startSeconds: number; endSeconds: number }> = [];
  let cursor = 0;
  while (cursor < totalDurationSeconds) {
    const nextEnd = Math.min(totalDurationSeconds, cursor + evenChunkSize);
    chunks.push({ startSeconds: cursor, endSeconds: nextEnd });
    cursor = nextEnd;
  }
  return chunks;
}

function shiftChunkSectionsIfRelative(
  sections: LectureSection[],
  chunkStart: number,
  chunkEnd: number,
  totalDuration?: number
): LectureSection[] {
  if (chunkStart < 60 || sections.length === 0) {
    return sections;
  }
  const chunkSpan = chunkEnd - chunkStart;
  const allLookRelative = sections.every(
    (s) => s.timestampSeconds < chunkStart - 15 && s.timestampSeconds <= chunkSpan + 30
  );
  if (!allLookRelative) {
    return sections;
  }

  const maxLimit =
    totalDuration && totalDuration > 1
      ? Math.max(0, Number((totalDuration - PRE_TRANSITION_OFFSET_SECONDS).toFixed(2)))
      : null;

  return sections.map((sec) => {
    const shifted = Number((sec.timestampSeconds + chunkStart).toFixed(2));
    const clamped = maxLimit !== null ? Math.min(shifted, maxLimit) : shifted;
    return {
      ...sec,
      timestampSeconds: clamped,
      timestampLabel: formatTimestamp(clamped)
    };
  });
}

function deduplicateMergedSections(sections: LectureSection[]): LectureSection[] {
  const sorted = [...sections].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  const deduped: LectureSection[] = [];
  for (const sec of sorted) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs(sec.timestampSeconds - prev.timestampSeconds) <= 4 &&
      sec.topic.trim().toLowerCase() === prev.topic.trim().toLowerCase()
    ) {
      if (sec.notesMarkdown.length > prev.notesMarkdown.length) {
        deduped[deduped.length - 1] = sec;
      }
      continue;
    }
    deduped.push(sec);
  }
  return deduped;
}

async function analyzeSegmentWithFallbacks(
  trimmedUrl: string,
  trimmedKey: string,
  candidateModels: string[],
  maxRetries: number,
  delayFn: (attempt: number) => number,
  discoverOnFailure: boolean,
  segment: VideoSegmentRequest,
  signal?: AbortSignal,
  requestTimeoutMs?: number,
  onStatus?: (msg: string) => void
): Promise<{
  lecture: Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">;
  usedModel: string;
}> {
  let lastRealError: SingleAttemptError | null = null;
  const triedModels = new Set<string>();

  const tryCandidate = async (
    candidateModel: string,
    previousError: SingleAttemptError | null
  ): Promise<SingleAttemptResult | SingleAttemptError> => {
    triedModels.add(candidateModel);
    let candidateError: SingleAttemptError | null = previousError;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const result = await requestGenerateContent(
        trimmedUrl,
        trimmedKey,
        candidateModel,
        false,
        segment,
        signal,
        requestTimeoutMs
      );
      if (result.kind === "success") {
        return result;
      }
      if (result.videoMetadataUnsupported) {
        const err = new Error("VIDEO_METADATA_UNSUPPORTED");
        (err as Error & { isVideoMetadataUnsupported?: boolean }).isVideoMetadataUnsupported =
          true;
        throw err;
      }
      if (result.emptyFetchResponse) {
        throw new Error((candidateError ?? result).mappedError);
      }

      candidateError = result;

      if (!result.retryable && !result.fallbackEligible) {
        throw new Error(result.mappedError);
      }
      if (result.retryable && attempt < maxRetries) {
        onStatus?.(`Retrying ${candidateModel}...`);
        await sleep(delayFn(attempt));
        continue;
      }
      return result;
    }

    return (
      candidateError ?? {
        kind: "error",
        status: 0,
        apiMessage: "",
        mappedError: "Gemini failed to analyze this lecture. Please try again.",
        retryable: false,
        fallbackEligible: false
      }
    );
  };

  for (const candidateModel of candidateModels) {
    const outcome = await tryCandidate(candidateModel, lastRealError);
    if (outcome.kind === "success") {
      return { lecture: outcome.lecture, usedModel: candidateModel };
    }
    lastRealError = outcome;
    if (!outcome.fallbackEligible) {
      throw new Error(outcome.mappedError);
    }
    onStatus?.(`${candidateModel} busy/unavailable, trying fallback model...`);
  }

  if (discoverOnFailure && lastRealError?.fallbackEligible) {
    try {
      const liveModels = await listAvailableGeminiModels(trimmedKey);
      let discoveredAttempts = 0;
      for (const live of liveModels) {
        if (triedModels.has(live.id)) continue;
        if (discoveredAttempts >= MAX_DISCOVERED_FALLBACK_MODELS) break;
        discoveredAttempts += 1;
        const outcome = await tryCandidate(live.id, lastRealError);
        if (outcome.kind === "success") {
          return { lecture: outcome.lecture, usedModel: live.id };
        }
        lastRealError = outcome;
      }
    } catch {
      // Ignore model discovery failure and surface the primary mapped error below.
    }
  }

  throw new Error(
    lastRealError?.mappedError ?? "Gemini failed to analyze this lecture. Please try again."
  );
}

/**
 * Calls Google Gemini generateContent with a YouTube URL to extract structured lecture notes.
 * Automatically retries transient 5xx/503 spikes, falls back across working models, and
 * chunks very long lectures (>30 min) in parallel with video_metadata offsets.
 */
export async function analyzeLectureVideo(
  youtubeUrl: string,
  apiKey: string,
  model: string = DEFAULT_MODEL,
  options: AnalyzeLectureOptions = {}
): Promise<Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error(MISSING_API_KEY_ERROR);
  }

  const trimmedUrl = youtubeUrl.trim();
  if (!trimmedUrl) {
    throw new Error("No active YouTube lecture URL was provided.");
  }

  const primaryModel = normalizeModelId(model) || DEFAULT_MODEL;
  const fallbackPool = options.fallbackModels ?? [...DEFAULT_FALLBACK_MODELS];
  const candidateModels = Array.from(
    new Set([primaryModel, ...fallbackPool.map(normalizeModelId).filter(Boolean)])
  );

  const maxRetries = options.maxRetriesPerModel ?? 1;
  const delayFn = options.retryDelayMs ?? defaultRetryDelayMs;
  const discoverOnFailure = options.discoverModelsOnFailure ?? true;
  const duration = options.videoDurationSeconds;
  const chapters = options.chapters;
  const onProgress = options.onProgress;
  const signal = options.signal;
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  if (
    typeof duration === "number" &&
    Number.isFinite(duration) &&
    duration > LONG_VIDEO_CHUNK_THRESHOLD_SECONDS
  ) {
    const chunks = buildVideoChunks(duration);
    onProgress?.(
      `Analyzing ${chunks.length} lecture segments in parallel with ${primaryModel}...`,
      10
    );

    const chunkResults = new Array<Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt"> | null>(
      chunks.length
    ).fill(null);
    let completedCount = 0;
    let videoMetadataRejected = false;
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < chunks.length && !videoMetadataRejected && !signal?.aborted) {
        const idx = nextIndex++;
        const chunk = chunks[idx]!;
        try {
          const { lecture } = await analyzeSegmentWithFallbacks(
            trimmedUrl,
            trimmedKey,
            candidateModels,
            maxRetries,
            delayFn,
            discoverOnFailure,
            {
              videoDurationSeconds: duration,
              chapters,
              chunkStartSeconds: chunk.startSeconds,
              chunkEndSeconds: chunk.endSeconds
            },
            signal,
            requestTimeoutMs
          );

          chunkResults[idx] = {
            ...lecture,
            sections: shiftChunkSectionsIfRelative(
              lecture.sections,
              chunk.startSeconds,
              chunk.endSeconds,
              duration
            )
          };
          completedCount += 1;
          onProgress?.(
            `Analyzed segment ${completedCount}/${chunks.length}...`,
            10 + Math.round((completedCount / chunks.length) * 14)
          );
          if (options.onPartial) {
            const done = chunkResults.filter(Boolean) as Array<
              Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">
            >;
            options.onPartial({
              videoTitle: done.find((d) => d.videoTitle)?.videoTitle ?? "Untitled Lecture",
              summary: done.map((d) => d.summary).filter(Boolean).slice(0, 3).join(" "),
              sections: deduplicateMergedSections(done.flatMap((d) => d.sections))
            });
          }
        } catch (err) {
          if (
            (err as Error & { isVideoMetadataUnsupported?: boolean })
              ?.isVideoMetadataUnsupported
          ) {
            videoMetadataRejected = true;
            return;
          }
          if (
            err instanceof Error &&
            err.message.includes("did not detect any lecture sections") &&
            chunks.length > 1
          ) {
            completedCount += 1;
            continue;
          }
          throw err;
        }
      }
    };

    const workerCount = Math.min(CHUNK_CONCURRENCY, chunks.length);
    let chunkFallbackToSinglePass = false;
    try {
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    } catch (err) {
      if (
        !signal?.aborted &&
        err instanceof Error &&
        /Network request to Gemini failed|timed out/i.test(err.message)
      ) {
        chunkFallbackToSinglePass = true;
      } else {
        throw err;
      }
    }

    if (!videoMetadataRejected && !chunkFallbackToSinglePass) {
      const mergedSections: LectureSection[] = [];
      const summaries: string[] = [];
      let resolvedTitle = "Untitled Lecture";

      for (const res of chunkResults) {
        if (!res) continue;
        if (
          resolvedTitle === "Untitled Lecture" &&
          res.videoTitle &&
          res.videoTitle !== "Untitled Lecture"
        ) {
          resolvedTitle = res.videoTitle;
        }
        if (res.summary) {
          summaries.push(res.summary);
        }
        mergedSections.push(...res.sections);
      }

      if (mergedSections.length > 0) {
        const uniqueSummaries = Array.from(new Set(summaries));
        return {
          videoTitle: resolvedTitle,
          summary: uniqueSummaries.slice(0, 3).join(" "),
          sections: deduplicateMergedSections(mergedSections)
        };
      }
    }
  }

  onProgress?.(`Analyzing lecture with ${primaryModel}...`, 12);
  const { lecture } = await analyzeSegmentWithFallbacks(
    trimmedUrl,
    trimmedKey,
    candidateModels,
    maxRetries,
    delayFn,
    discoverOnFailure,
    {
      videoDurationSeconds: duration,
      chapters
    },
    signal,
    requestTimeoutMs,
    (statusMsg) => onProgress?.(statusMsg, 16)
  );
  return lecture;
}
