import { DEFAULT_MODEL, type LectureRecord, type LectureSection, type QuestionItem } from "../types/qwerty";
import { formatTimestamp } from "./time";

export const MISSING_API_KEY_ERROR =
  "MISSING_API_KEY: Please add your Gemini API key in the Qwerty toolbar popup before generating notes.";

const LECTURE_ANALYSIS_PROMPT = `You are an expert academic note-taker analyzing a YouTube lecture video.
Watch the entire lecture carefully and detect EVERY distinct slide change, whiteboard update, diagram, topic transition, and solved problem/example.

For each moment, pick the exact timestampSeconds when the slide, diagram, or whiteboard writing is completely finished and unobstructed so a screenshot at that second captures the clearest visual.

Return ONLY valid JSON matching this exact shape:
{
  "videoTitle": "Concise descriptive title of the lecture",
  "summary": "2-4 sentence executive summary of the full lecture",
  "sections": [
    {
      "timestampSeconds": 125,
      "timestampLabel": "02:05",
      "topic": "Short section title",
      "notesMarkdown": "Structured Markdown notes. Render equations using LaTeX ($...$ inline, $$...$$ block) and code using fenced code blocks.",
      "questions": [
        {
          "question": "Problem or question posed/solved by the instructor (omit array items if none in this section)",
          "solution": "Clear step-by-step solution with LaTeX math where applicable"
        }
      ]
    }
  ]
}

Rules:
- Order sections chronologically by timestampSeconds (integer >= 0).
- Never invent timestamps beyond the video's content.
- Ensure every solved example or walkthrough appears in that section's questions array.`;

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
    finishReason?: string;
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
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
    parsed = JSON.parse(cleaned);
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
      const rawSeconds = Number(sec.timestampSeconds ?? 0);
      const timestampSeconds = Number.isFinite(rawSeconds) && rawSeconds >= 0
        ? Math.floor(rawSeconds)
        : 0;
      const providedLabel = typeof sec.timestampLabel === "string" ? sec.timestampLabel.trim() : "";

      return {
        id: typeof sec.id === "string" && sec.id.trim() ? sec.id.trim() : createSectionId(idx),
        timestampSeconds,
        timestampLabel: providedLabel || formatTimestamp(timestampSeconds),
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

function mapGeminiHttpError(status: number, body: GeminiApiResponse | null): string {
  const apiMessage = body?.error?.message?.trim() ?? "";

  if (status === 401 || status === 403 || /api key not valid/i.test(apiMessage)) {
    return "Invalid or unauthorized Gemini API key. Check your key in the Qwerty toolbar popup.";
  }
  if (status === 429) {
    return "Gemini API rate limit or quota exceeded. Wait a moment or switch to Gemini 3.8 Flash.";
  }
  if (status === 404 || /private|unavailable|not found|inaccessible/i.test(apiMessage)) {
    return `Unable to access video or selected Gemini model${apiMessage ? `: ${apiMessage}` : ". Ensure the YouTube video is public and your model ID in Qwerty Settings is valid (e.g. gemini-3.8-flash)."}`;
  }
  if (status === 400) {
    return `Gemini rejected the request${apiMessage ? `: ${apiMessage}` : ". Ensure this is a public YouTube lecture URL."}`;
  }
  return `Gemini API error (HTTP ${status})${apiMessage ? `: ${apiMessage}` : "."}`;
}

/**
 * Calls Google Gemini generateContent with a YouTube URL to extract structured lecture notes.
 */
export async function analyzeLectureVideo(
  youtubeUrl: string,
  apiKey: string,
  model: string = DEFAULT_MODEL
): Promise<Omit<LectureRecord, "videoId" | "videoUrl" | "updatedAt">> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error(MISSING_API_KEY_ERROR);
  }

  const trimmedUrl = youtubeUrl.trim();
  if (!trimmedUrl) {
    throw new Error("No active YouTube lecture URL was provided.");
  }

  const activeModel = model.trim().replace(/^models\//i, "") || DEFAULT_MODEL;
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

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
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.2
        }
      })
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Network request to Gemini failed: ${msg}`);
  }

  let body: GeminiApiResponse | null = null;
  try {
    body = (await response.json()) as GeminiApiResponse;
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new Error(mapGeminiHttpError(response.status, body));
  }

  const candidate = body?.candidates?.[0];
  const rawText = candidate?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("\n")
    .trim();

  if (!rawText) {
    const reason = candidate?.finishReason ? ` (reason: ${candidate.finishReason})` : "";
    throw new Error(`Gemini returned no text output for this video${reason}.`);
  }

  return parseGeminiLectureResponse(rawText);
}
