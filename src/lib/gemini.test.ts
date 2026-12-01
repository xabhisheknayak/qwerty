import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyzeLectureVideo,
  buildGenerationConfig,
  checkAllModelsQuota,
  checkModelQuota,
  listAvailableGeminiModels,
  MISSING_API_KEY_ERROR,
  parseGeminiLectureResponse
} from "./gemini";

const SAMPLE_LECTURE_JSON = JSON.stringify({
  videoTitle: "Linear Algebra",
  summary: "Eigenvalues and eigenvectors.",
  sections: [
    {
      timestampSeconds: 42,
      timestampLabel: "00:42",
      topic: "Characteristic Polynomial",
      notesMarkdown: "$\\det(A - \\lambda I) = 0$",
      questions: []
    }
  ]
});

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

  it("captures each topic 0.5 seconds before topicEndSeconds transition and preserves sub-second precision", () => {
    const raw = JSON.stringify({
      videoTitle: "Physics Mechanics",
      summary: "Kinematics and Newton's laws.",
      sections: [
        {
          topicStartSeconds: 120.0,
          topicEndSeconds: 245.8,
          topic: "Newton's Second Law",
          notesMarkdown: "$F = ma$",
          questions: []
        },
        {
          topicStartSeconds: 5.0,
          topicEndSeconds: 120.0,
          topic: "Velocity and Acceleration",
          notesMarkdown: "$a = \\frac{dv}{dt}$",
          questions: []
        },
        {
          topicStartSeconds: 0.0,
          topicEndSeconds: 0.2,
          topic: "Quick Intro",
          notesMarkdown: "Course outline",
          questions: []
        }
      ]
    });

    const result = parseGeminiLectureResponse(raw);
    expect(result.sections).toHaveLength(3);
    expect(result.sections[0]?.topic).toBe("Quick Intro");
    expect(result.sections[0]?.timestampSeconds).toBe(0);
    expect(result.sections[0]?.timestampLabel).toBe("00:00");

    expect(result.sections[1]?.topic).toBe("Velocity and Acceleration");
    expect(result.sections[1]?.timestampSeconds).toBe(119.5);
    expect(result.sections[1]?.timestampLabel).toBe("01:59");

    expect(result.sections[2]?.topic).toBe("Newton's Second Law");
    expect(result.sections[2]?.timestampSeconds).toBe(245.3);
    expect(result.sections[2]?.timestampLabel).toBe("04:05");
  });

  it("throws a descriptive error on malformed JSON", () => {
    expect(() => parseGeminiLectureResponse("{bad json")).toThrow(/malformed JSON/i);
  });

  it("builds version-appropriate generationConfig without deprecated temperature on 3.x/4.x", () => {
    expect(buildGenerationConfig("gemini-2.5-flash")).toEqual({
      responseMimeType: "application/json",
      temperature: 0.2
    });
    expect(buildGenerationConfig("gemini-3.8-flash")).toEqual({
      responseMimeType: "application/json"
    });
    expect(buildGenerationConfig("gemini-4-hydrogen")).toEqual({
      responseMimeType: "application/json",
      thinkingConfig: {
        thinkingLevel: "low",
        includeThoughts: false
      }
    });
    expect(buildGenerationConfig("gemini-4-hydrogen", true)).toEqual({
      responseMimeType: "application/json"
    });
  });

  it("ignores thought parts returned by higher thinking models", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: "Let me analyze the video timestamps first..." },
                  { text: SAMPLE_LECTURE_JSON }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=abc",
      "valid-key",
      "gemini-4-hydrogen",
      { retryDelayMs: () => 0 }
    );
    expect(result.videoTitle).toBe("Linear Algebra");
    expect(result.sections).toHaveLength(1);
  });

  it("retries with minimal generationConfig when a model rejects optional config fields", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "Unknown name \"thinkingConfig\" in generationConfig" }
          }),
          { status: 400 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: SAMPLE_LECTURE_JSON }] } }]
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=abc",
      "valid-key",
      "gemini-4-hydrogen",
      { retryDelayMs: () => 0, discoverModelsOnFailure: false }
    );
    expect(result.videoTitle).toBe("Linear Algebra");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(secondBody.generationConfig).toEqual({ responseMimeType: "application/json" });
  });

  it("retries HTTP 503 high demand and falls back to another working model", async () => {
    const fetchMock = vi
      .fn()
      // Primary model fails twice with 503 (initial + 1 retry)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "This model is currently experiencing high demand." }
          }),
          { status: 503 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "This model is currently experiencing high demand." }
          }),
          { status: 503 }
        )
      )
      // Fallback model succeeds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: SAMPLE_LECTURE_JSON }] } }]
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=abc",
      "valid-key",
      "gemini-3.8-flash",
      {
        fallbackModels: ["gemini-4-hydrogen"],
        maxRetriesPerModel: 1,
        retryDelayMs: () => 0,
        discoverModelsOnFailure: false
      }
    );

    expect(result.videoTitle).toBe("Linear Algebra");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("gemini-4-hydrogen:generateContent");
  });

  it("falls back when a paid-tier model returns HTTP 403 tier restriction", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "Model gemini-4-carbon is not available on the Free tier." }
          }),
          { status: 403 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: SAMPLE_LECTURE_JSON }] } }]
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=abc",
      "valid-key",
      "gemini-4-carbon",
      {
        fallbackModels: ["gemini-4-hydrogen"],
        retryDelayMs: () => 0,
        discoverModelsOnFailure: false
      }
    );

    expect(result.videoTitle).toBe("Linear Algebra");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("gemini-4-hydrogen:generateContent");
  });

  it("lists and sorts generateContent-capable Gemini models for an API key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            models: [
              {
                name: "models/gemini-3.6-flash",
                displayName: "Gemini 3.6 Flash",
                supportedGenerationMethods: ["generateContent"]
              },
              {
                name: "models/text-embedding-004",
                displayName: "Text Embedding",
                supportedGenerationMethods: ["embedContent"]
              },
              {
                name: "models/gemini-4-hydrogen",
                displayName: "Gemini 4 Hydrogen",
                supportedGenerationMethods: ["generateContent", "countTokens"]
              }
            ]
          }),
          { status: 200 }
        )
      )
    );

    const models = await listAvailableGeminiModels("valid-key");
    expect(models.map((m) => m.id)).toEqual(["gemini-4-hydrogen", "gemini-3.6-flash"]);
  });

  it("checks live quota status including 200 available, 429 QuotaFailure details, and 503 high demand", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }), {
            status: 200
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: {
                message: "Quota exceeded for metric.",
                details: [
                  {
                    "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                    violations: [
                      {
                        quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests",
                        quotaValue: "0"
                      }
                    ]
                  },
                  {
                    "@type": "type.googleapis.com/google.rpc.RetryInfo",
                    retryDelay: "28s"
                  }
                ]
              }
            }),
            { status: 429 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ error: { message: "Model experiencing high demand." } }),
            { status: 503 }
          )
        )
    );

    const results = await checkAllModelsQuota("valid-key", [
      "gemini-4-hydrogen",
      "gemini-4-carbon",
      "gemini-3.8-flash",
      "gemini-4-hydrogen"
    ]);

    expect(results).toHaveLength(3);
    expect(results[0]?.status).toBe("available");
    expect(results[0]?.latencyMs).toBeGreaterThan(0);
    expect(results[1]?.status).toBe("rate_limited");
    expect(results[1]?.quotaMetric).toBe("generate_content_free_tier_requests");
    expect(results[1]?.retryAfterSeconds).toBe(28);
    expect(results[1]?.summary).toMatch(/Zero quota/i);
    expect(results[2]?.status).toBe("high_demand");
  });

  it("stops batch quota probing early when API key is invalid", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { message: "API key not valid." } }), {
          status: 400
        })
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const single = await checkModelQuota("bad-key", "gemini-3.8-flash");
    expect(single.status).toBe("invalid_key");

    fetchMock.mockClear();
    const batch = await checkAllModelsQuota("bad-key", [
      "gemini-3.8-flash",
      "gemini-4-hydrogen",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite"
    ]);
    expect(batch).toHaveLength(3);
    expect(batch[0]?.status).toBe("invalid_key");
    expect(fetchMock).toHaveBeenCalledTimes(3);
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
