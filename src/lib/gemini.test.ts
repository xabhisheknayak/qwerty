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

  it("prefers screenshotSeconds clamped inside [topicStartSeconds, topicEndSeconds] and parses MM:SS strings", () => {
    const raw = JSON.stringify({
      videoTitle: "Deep Learning",
      summary: "Backpropagation details.",
      sections: [
        {
          topicStartSeconds: "01:00",
          topicEndSeconds: "02:30",
          screenshotSeconds: "02:14.5",
          topic: "Chain Rule Graph",
          notesMarkdown: "Full computation graph.",
          questions: []
        },
        {
          topicStartSeconds: 180,
          topicEndSeconds: 260,
          screenshotSeconds: 300,
          topic: "Clamped Upper Bound",
          notesMarkdown: "Clamped inside topic end.",
          questions: []
        }
      ]
    });

    const result = parseGeminiLectureResponse(raw);
    expect(result.sections).toHaveLength(2);
    expect(result.sections[0]?.timestampSeconds).toBe(134.5);
    expect(result.sections[0]?.timestampLabel).toBe("02:14");
    expect(result.sections[1]?.timestampSeconds).toBe(259.5);
    expect(result.sections[1]?.timestampLabel).toBe("04:19");
  });

  it("parses MM:SS and H:MM:SS screenshotTime fields and clamps to maxDurationSeconds", () => {
    const raw = JSON.stringify({
      videoTitle: "Distributed Systems",
      summary: "Raft and Paxos.",
      sections: [
        {
          topicStartTime: "04:00",
          topicEndTime: "08:30",
          screenshotTime: "07:45",
          topic: "Leader Election",
          notesMarkdown: "Term numbers and RequestVote RPC.",
          questions: []
        },
        {
          topicStartTime: "1:02:00",
          topicEndTime: "1:08:00",
          screenshotTime: "1:06:30",
          topic: "Log Compaction",
          notesMarkdown: "Snapshotting state machine.",
          questions: []
        }
      ]
    });

    const result = parseGeminiLectureResponse(raw, 3900);
    expect(result.sections[0]?.timestampSeconds).toBe(465);
    expect(result.sections[0]?.timestampLabel).toBe("07:45");
    // 1:06:30 = 3990s > maxDurationSeconds (3900s), clamped to 3899.5s (1:04:59)
    expect(result.sections[1]?.timestampSeconds).toBe(3899.5);
    expect(result.sections[1]?.timestampLabel).toBe("1:04:59");
  });

  it("chunks long lectures (>30 min) in parallel with video_metadata offsets, normalizes relative timestamps, and falls back if unsupported", async () => {
    const fetchMock = vi.fn().mockImplementation((_url, init) => {
      const parsedBody = JSON.parse(String(init?.body ?? "{}"));
      const startOffset = parsedBody?.contents?.[0]?.parts?.[0]?.video_metadata?.start_offset;
      if (startOffset === "0s") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          videoTitle: "Long Lecture",
                          summary: "Part 1.",
                          sections: [
                            {
                              topicStartTime: "00:10",
                              topicEndTime: "04:00",
                              screenshotTime: "03:45",
                              topic: "Part 1 Topic",
                              notesMarkdown: "Intro notes",
                              questions: []
                            }
                          ]
                        })
                      }
                    ]
                  }
                }
              ]
            }),
            { status: 200 }
          )
        );
      }

      // Chunk 2 [1200s, 2400s] returns clip-relative 02:00 instead of 22:00 -> shifted to 1320s
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        videoTitle: "Long Lecture",
                        summary: "Part 2.",
                        sections: [
                          {
                            topicStartTime: "00:20",
                            topicEndTime: "02:30",
                            screenshotTime: "02:00",
                            topic: "Part 2 Topic",
                            notesMarkdown: "Deep notes",
                            questions: []
                          }
                        ]
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const chunked = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=longvid",
      "valid-key",
      "gemini-3.8-flash",
      {
        videoDurationSeconds: 2400,
        chapters: [{ timestampSeconds: 1220, timestampLabel: "20:20", title: "Part 2 Chapter" }],
        retryDelayMs: () => 0,
        discoverModelsOnFailure: false
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstPayload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(firstPayload.contents[0].parts[0].video_metadata).toEqual({
      start_offset: "0s",
      end_offset: "1200s"
    });
    const secondPayload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(secondPayload.contents[0].parts[1].text).toContain("20:20 — Part 2 Chapter");

    expect(chunked.sections).toHaveLength(2);
    expect(chunked.sections[0]?.timestampSeconds).toBe(225);
    expect(chunked.sections[1]?.timestampSeconds).toBe(1320);
    expect(chunked.sections[1]?.timestampLabel).toBe("22:00");

    // Fallback to single-pass if video_metadata is rejected with 400
    const fallbackMock = vi.fn().mockImplementation((_url, init) => {
      const parsedBody = JSON.parse(String(init?.body ?? "{}"));
      if (parsedBody?.contents?.[0]?.parts?.[0]?.video_metadata) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: { message: "Unknown name \"video_metadata\" in part" } }),
            { status: 400 }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: SAMPLE_LECTURE_JSON }] } }]
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fallbackMock);

    const singleFallback = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=longvid",
      "valid-key",
      "gemini-3.8-flash",
      {
        videoDurationSeconds: 2400,
        retryDelayMs: () => 0,
        discoverModelsOnFailure: false
      }
    );
    expect(singleFallback.videoTitle).toBe("Linear Algebra");
    expect(fallbackMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("throws a descriptive error on malformed JSON", () => {
    expect(() => parseGeminiLectureResponse("{bad json")).toThrow(/malformed JSON/i);
  });

  it("repairs unescaped LaTeX backslashes, raw newlines, and trailing commas", () => {
    const raw = `{
      "videoTitle": "Quantum Mechanics",
      "summary": "Wave equations and operators.",
      "sections": [
        {
          "topicEndSeconds": 95,
          "topic": "Eigenvalues",
          "notesMarkdown": "$\\alpha + \\lambda + \\sigma + \\underline{x} + \\{0,1\\}$
Next line in markdown",
          "questions": [
            {
              "question": "Compute $\\det(A - \\lambda I)$",
              "solution": "Set $\\psi = 0$",
            },
          ],
        },
      ],
    }`;

    const result = parseGeminiLectureResponse(raw);
    expect(result.videoTitle).toBe("Quantum Mechanics");
    expect(result.sections).toHaveLength(1);
    expect(result.sections[0]?.notesMarkdown).toContain("\\alpha");
    expect(result.sections[0]?.notesMarkdown).toContain("\\underline{x}");
    expect(result.sections[0]?.notesMarkdown).toContain("Next line in markdown");
    expect(result.sections[0]?.questions[0]?.question).toContain("\\lambda");
  });

  it("extracts lecture JSON when wrapped in prose containing braces and fences", () => {
    const raw = [
      "Here is the lecture summary {format: json}:",
      "```json",
      SAMPLE_LECTURE_JSON,
      "```",
      "Let me know if you need {anything else}."
    ].join("\n");

    const result = parseGeminiLectureResponse(raw);
    expect(result.videoTitle).toBe("Linear Algebra");
    expect(result.sections[0]?.topic).toBe("Characteristic Polynomial");
  });

  it("repairs unescaped internal double quotes inside string values", () => {
    const raw = `{
      "videoTitle": "The "Sandwich" Theorem",
      "summary": "Also called the "squeeze theorem" in analysis.",
      "sections": [
        {
          "topicEndSeconds": 40,
          "topic": "Limit Bounds",
          "notesMarkdown": "The professor calls this "bounding from both sides" for limits.",
          "questions": []
        }
      ]
    }`;

    const result = parseGeminiLectureResponse(raw);
    expect(result.videoTitle).toBe('The "Sandwich" Theorem');
    expect(result.sections[0]?.notesMarkdown).toContain('"bounding from both sides"');
  });

  it("salvages completed sections from truncated MAX_TOKENS JSON output", () => {
    const truncated = `{
      "videoTitle": "MIT 18.06",
      "summary": "Row and column pictures.",
      "sections": [
        {
          "topicEndSeconds": 120,
          "topic": "Row Picture",
          "notesMarkdown": "Intersecting planes.",
          "questions": []
        },
        {
          "topicEndSeconds": 240,
          "topic": "Column Picture",
          "notesMarkdown": "Linear combinations.",
          "questions": []
        },
        {
          "topicEndSeconds": 360,
          "topic": "Matrix Form",
          "notesMarkdown": "Truncated mid-sent`;

    const result = parseGeminiLectureResponse(truncated);
    expect(result.videoTitle).toBe("MIT 18.06");
    expect(result.sections).toHaveLength(2);
    expect(result.sections[1]?.topic).toBe("Column Picture");
  });

  it("joins split multi-part text responses cleanly and falls back when unparseable JSON persists", async () => {
    const splitPartsMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: '{"videoTitle":"Split ' },
                  { text: 'Lecture","summary":"OK","sections":[{"topicEndSeconds":30,"topic":"Part 1","notesMarkdown":"Notes","questions":[]}]}' }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", splitPartsMock);

    const splitResult = await analyzeLectureVideo(
      "https://www.youtube.com/watch?v=abc",
      "valid-key",
      "gemini-4-hydrogen",
      { retryDelayMs: () => 0, discoverModelsOnFailure: false }
    );
    expect(splitResult.videoTitle).toBe("Split Lecture");

    const fallbackMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{unrecoverable" }] } }]
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{still bad" }] } }]
          }),
          { status: 200 }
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
    vi.stubGlobal("fetch", fallbackMock);

    const fallbackResult = await analyzeLectureVideo(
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
    expect(fallbackResult.videoTitle).toBe("Linear Algebra");
    expect(fallbackMock).toHaveBeenCalledTimes(3);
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

  it("retries and falls back to another model when fetch rejects with Failed to fetch", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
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
      {
        fallbackModels: ["gemini-3.8-flash"],
        maxRetriesPerModel: 1,
        retryDelayMs: () => 0,
        discoverModelsOnFailure: false
      }
    );

    expect(result.videoTitle).toBe("Linear Algebra");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain("gemini-3.8-flash:generateContent");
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
