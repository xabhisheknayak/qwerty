import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  db,
  deleteLecture,
  getLecture,
  listLectures,
  saveLecture
} from "./db";
import type { LectureRecord } from "../types/qwerty";

function makeLecture(
  overrides: Partial<LectureRecord> & { videoId: string }
): LectureRecord {
  return {
    videoUrl: `https://www.youtube.com/watch?v=${overrides.videoId}`,
    videoTitle: `Lecture ${overrides.videoId}`,
    summary: "Summary notes",
    sections: [
      {
        id: "sec-1",
        timestampSeconds: 95,
        timestampLabel: "01:35",
        topic: "Introduction",
        notesMarkdown: "Euler's identity: $e^{i\\pi} + 1 = 0$",
        questions: [
          {
            question: "What is e^(i*pi)?",
            solution: "-1"
          }
        ],
        screenshotDataUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
      }
    ],
    updatedAt: 1_000,
    ...overrides
  };
}

describe("QwertyDB lecture persistence", () => {
  beforeEach(async () => {
    await db.lectures.clear();
  });

  it("saves and fetches a full lecture record by videoId", async () => {
    const lecture = makeLecture({ videoId: "abc123", updatedAt: 2_000 });
    await saveLecture(lecture);

    const loaded = await getLecture("abc123");
    expect(loaded).toEqual(lecture);
  });

  it("overwrites existing lectures on upsert and auto-stamps updatedAt when omitted", async () => {
    await saveLecture(makeLecture({ videoId: "vid-1", summary: "Initial" }));
    const saved = await saveLecture({
      videoId: "vid-1",
      videoUrl: "https://www.youtube.com/watch?v=vid-1",
      videoTitle: "Updated Title",
      summary: "Revised",
      sections: []
    });

    expect(saved.updatedAt).toBeGreaterThan(0);

    const all = await listLectures();
    expect(all).toHaveLength(1);
    expect(all[0]?.videoTitle).toBe("Updated Title");
    expect(all[0]?.summary).toBe("Revised");
  });

  it("lists lectures ordered by newest updatedAt descending", async () => {
    await saveLecture(makeLecture({ videoId: "old", updatedAt: 1_000 }));
    await saveLecture(makeLecture({ videoId: "newest", updatedAt: 3_000 }));
    await saveLecture(makeLecture({ videoId: "middle", updatedAt: 2_000 }));

    const ordered = await listLectures();
    expect(ordered.map((item) => item.videoId)).toEqual([
      "newest",
      "middle",
      "old"
    ]);
  });

  it("deletes a lecture by videoId", async () => {
    await saveLecture(makeLecture({ videoId: "keep", updatedAt: 1_000 }));
    await saveLecture(makeLecture({ videoId: "remove", updatedAt: 2_000 }));

    await deleteLecture("remove");

    expect(await getLecture("remove")).toBeUndefined();
    const remaining = await listLectures();
    expect(remaining.map((item) => item.videoId)).toEqual(["keep"]);
  });
});
