import {
  DEFAULT_MODEL,
  type GeminiModelInfo,
  type LectureRecord,
  type LectureSection,
  type ModelQuotaCheckResult,
  type QuestionItem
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

const LECTURE_ANALYSIS_PROMPT = `You are an expert academic note-taker analyzing a YouTube lecture video.
Watch the ENTIRE lecture carefully from start to finish and identify EVERY distinct topic taught by the teacher/professor, including every whiteboard/chalkboard page, slide, diagram, and solved example/problem.

CRITICAL SCREENSHOT TIMING RULE (Teacher's Completed Notes):
- In a lecture, the teacher writes notes on the board/tablet or builds up a slide while explaining a topic. At the start of a topic the board is empty or incomplete.
- A topic's true "notes" only exist when the teacher has FINISHED teaching and writing that topic, right BEFORE they move to the next topic, erase/clear the board, or switch to the next slide.
- For EVERY topic taught, report "topicEndSeconds" as the exact timestamp (in seconds, decimal allowed e.g. 125.0 or 125.5) when the teacher finishes that topic and is about to transition to the next topic / erase the board / change slides (or for the last topic, right before the video ends/outro).
- Our capture engine will automatically take the screenshot 0.5 seconds BEFORE "topicEndSeconds" (at topicEndSeconds - 0.5s) so it captures the teacher's complete, unobstructed notes for EVERY topic taught.

Return ONLY valid JSON matching this exact shape:
{
  "videoTitle": "Concise descriptive title of the lecture",
  "summary": "2-4 sentence executive summary of the full lecture",
  "sections": [
    {
      "topicStartSeconds": 12.0,
      "topicEndSeconds": 125.0,
      "topic": "Short descriptive name of the topic taught",
      "notesMarkdown": "Structured Markdown notes covering everything taught in this topic. Render equations using LaTeX ($...$ inline, $$...$$ block) and code using fenced code blocks.",
      "questions": [
        {
          "question": "Problem or question posed/solved by the instructor during this topic (omit array items if none)",
          "solution": "Clear step-by-step solution with LaTeX math where applicable"
        }
      ]
    }
  ]
}

Rules:
- Include EVERY single topic taught in the entire lecture—do not skip any topic, subtopic, or solved example.
- If the teacher erases/clears the board or switches slides mid-topic to continue on a fresh board/slide, emit a separate section for each full board/slide right before it is erased or switched so every written note is captured.
- Order sections chronologically by topicEndSeconds (number >= 0).
- Set topicEndSeconds to the exact moment the notes for that topic are completely written and visible, immediately before erasing, switching slides, or moving to the next topic (never at the empty start of a topic, and never after the board has already been cleared/switched).
- Never invent timestamps beyond the video's duration.
- Ensure every solved example or walkthrough appears in that section's questions array.`;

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
}

function createSectionId(index: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sec-${Date.now()}-${index}`;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function tryParseLectureJson(cleaned: string): unknown {
  try {
    return JSON.parse(cleaned);
  } catch {
    // Higher thinking models occasionally wrap JSON with leading/trailing prose.
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace > 0 || (firstBrace !== -1 && lastBrace > firstBrace && lastBrace < cleaned.length - 1)) {
      const sliced = cleaned.slice(firstBrace, lastBrace + 1);
      return JSON.parse(sliced);
    }
    throw new Error("MALFORMED_JSON");
  }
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

function resolveSectionCaptureTimestamp(sec: Record<string, unknown>): {
  timestampSeconds: number;
  derivedFromTopicEnd: boolean;
} {
  const hasTopicEnd =
    sec.topicEndSeconds !== undefined &&
    sec.topicEndSeconds !== null &&
    String(sec.topicEndSeconds).trim() !== "";

  if (hasTopicEnd) {
    const rawEnd = Number(sec.topicEndSeconds);
    if (Number.isFinite(rawEnd) && rawEnd >= 0) {
      const timestampSeconds = Math.max(
        0,
        Number((rawEnd - PRE_TRANSITION_OFFSET_SECONDS).toFixed(2))
      );
      return { timestampSeconds, derivedFromTopicEnd: true };
    }
  }

  const rawSeconds = Number(sec.timestampSeconds ?? 0);
  const timestampSeconds =
    Number.isFinite(rawSeconds) && rawSeconds >= 0
      ? Number(rawSeconds.toFixed(2))
      : 0;
  return { timestampSeconds, derivedFromTopicEnd: false };
}

/**
 * Validates and normalizes Gemini's raw JSON text into Qwerty's lecture payload.
 */
export function parseGeminiLectureResponse(
  rawText: string
): Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt"> {
  const cleaned = stripJsonFences(rawText);
  if (!cleaned) {
    throw new Error("Gemini returned an empty response. Please try again.");
  }

  let parsed: unknown;
  try {
    parsed = tryParseLectureJson(cleaned);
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

  const sections: LectureSection[] = record.sections
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((sec, idx) => {
      const { timestampSeconds, derivedFromTopicEnd } =
        resolveSectionCaptureTimestamp(sec);
      const providedLabel =
        typeof sec.timestampLabel === "string" ? sec.timestampLabel.trim() : "";

      return {
        id: typeof sec.id === "string" && sec.id.trim() ? sec.id.trim() : createSectionId(idx),
        timestampSeconds,
        timestampLabel: derivedFromTopicEnd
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

function extractAnswerText(parts: GeminiPart[] | undefined): string {
  if (!Array.isArray(parts) || parts.length === 0) return "";
  return parts
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("\n")
    .trim();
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
}

async function requestGenerateContent(
  trimmedUrl: string,
  trimmedKey: string,
  modelId: string,
  minimalConfig: boolean
): Promise<SingleAttemptResult | SingleAttemptError> {
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { file_data: { file_uri: trimmedUrl } },
              { text: LECTURE_ANALYSIS_PROMPT }
            ]
          }
        ],
        generationConfig: buildGenerationConfig(modelId, minimalConfig)
      })
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      kind: "error",
      status: 0,
      apiMessage: msg,
      mappedError: `Network request to Gemini failed: ${msg}`,
      retryable: true,
      fallbackEligible: false
    };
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
    if (!minimalConfig && isConfigCompatibilityError(response.status, apiMessage)) {
      return requestGenerateContent(trimmedUrl, trimmedKey, modelId, true);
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
  const rawText = extractAnswerText(candidate?.content?.parts);

  if (!rawText) {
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

  return {
    kind: "success",
    lecture: parseGeminiLectureResponse(rawText)
  };
}

/**
 * Calls Google Gemini generateContent with a YouTube URL to extract structured lecture notes.
 * Automatically retries transient 5xx/503 spikes and falls back across working models.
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

  let lastRealError: SingleAttemptError | null = null;
  const triedModels = new Set<string>();

  const tryCandidate = async (
    candidateModel: string,
    previousError: SingleAttemptError | null
  ): Promise<SingleAttemptResult | SingleAttemptError> => {
    triedModels.add(candidateModel);
    let candidateError: SingleAttemptError | null = previousError;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const result = await requestGenerateContent(trimmedUrl, trimmedKey, candidateModel, false);
      if (result.kind === "success") {
        return result;
      }
      if (result.emptyFetchResponse) {
        throw new Error((candidateError ?? result).mappedError);
      }

      candidateError = result;

      if (!result.retryable && !result.fallbackEligible) {
        throw new Error(result.mappedError);
      }
      if (result.retryable && attempt < maxRetries) {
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
      return outcome.lecture;
    }
    lastRealError = outcome;
    if (!outcome.fallbackEligible) {
      throw new Error(outcome.mappedError);
    }
  }

  if (discoverOnFailure && lastRealError?.fallbackEligible) {
    try {
      const liveModels = await listAvailableGeminiModels(trimmedKey);
      for (const live of liveModels) {
        if (triedModels.has(live.id)) continue;
        const outcome = await tryCandidate(live.id, lastRealError);
        if (outcome.kind === "success") {
          return outcome.lecture;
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
