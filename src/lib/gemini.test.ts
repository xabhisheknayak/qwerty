import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeLectureVideo,
  MISSING_API_KEY_ERROR,
  parseGeminiLectureResponse
} from "./gemini";

describe("gemini lecture analyzer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses fenced JSON, sorts chronologically, and fills missing IDs and labels", () => {
    const raw = [
      "```json",
      JSON.stringify({
        videoTitle: "Calculus I",
        summary: "Derivatives overview.",
        sections: [
          {
            timestampSeconds: 185,
            topic: "Power Rule",
            notesMarkdown: "$\\frac{d}{dx}x^n = nx^{n-1}$",
            questions: [{ question: "d/dx(x^3)", solution: "3x^2" }]
          },
          {
            timestampSeconds: 15,
            timestampLabel: "00:15",
            topic: "Limits Intro",
            notesMarkdown: "Introduces limits.",
            questions: []
          }
        ]
      }),
      "```"
    ].join("\n");

    const result = parseGeminiLectureResponse(raw);
    expect(result.videoTitle).toBe("Calculus I");
    expect(result.sections).toHaveLength(2);
    expect(result.sections[0]?.topic).toBe("Limits Intro");
    expect(result.sections[1]?.timestampLabel).toBe("03:05");
    expect(result.sections[0]?.id).toBeTruthy();
    expect(result.sections[1]?.questions[0]?.solution).toBe("3x^2");
  });

  it("throws a descriptive error on malformed JSON", () => {
    expect(() => parseGeminiLectureResponse("{bad json")).toThrow(/malformed JSON/i);
  });

  it("fails immediately with MISSING_API_KEY_ERROR when key is blank", async () => {
    await expect(
      analyzeLectureVideo("https://www.youtube.com/watch?v=abc", "   ")
    ).rejects.toThrow(MISSING_API_KEY_ERROR);
  });

  it("maps HTTP 401/403, 404, and 429 errors cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "API key not valid." } }), {
          status: 400
        })
      )
    );
    await expect(
      analyzeLectureVideo("https://www.youtube.com/watch?v=abc", "bad-key")
    ).rejects.toThrow(/Invalid or unauthorized Gemini API key/i);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Rate limit" } }), {
          status: 429
        })
      )
    );
    await expect(
      analyzeLectureVideo("https://www.youtube.com/watch?v=abc", "valid-key")
    ).rejects.toThrow(/rate limit/i);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Video is private" } }), {
          status: 404
        })
      )
    );
    await expect(
      analyzeLectureVideo("https://www.youtube.com/watch?v=abc", "valid-key")
    ).rejects.toThrow(/Unable to access video/i);
  });
});
