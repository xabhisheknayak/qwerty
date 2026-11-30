import { describe, expect, it } from "vitest";
import { lectureToMarkdown, renderMarkdownWithKatex } from "./markdown";
import type { LectureRecord } from "../types/qwerty";

describe("markdown and KaTeX helpers", () => {
  it("renders inline and block LaTeX equations with KaTeX", () => {
    const html = renderMarkdownWithKatex(
      "Inline $e^{i\\pi}+1=0$ and block:\n\n$$\\int_0^1 x^2\\,dx$$"
    );

    expect(html).toContain("katex");
    expect(html).toContain("katex-display");
  });

  it("keeps dollar signs inside code spans untouched and escapes raw HTML and unsafe links", () => {
    const html = renderMarkdownWithKatex(
      "Use `$HOME` in bash.\n\n[bad](javascript:alert(1))\n\n<script>alert(1)</script>"
    );

    expect(html).toContain("<code>$HOME</code>");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("serializes a LectureRecord to standalone Markdown", () => {
    const record: LectureRecord = {
      videoId: "vid123",
      videoUrl: "https://www.youtube.com/watch?v=vid123",
      videoTitle: "Linear Algebra Lec 1",
      summary: "Covers vectors and dot products.",
      updatedAt: 1000,
      sections: [
        {
          id: "s1",
          timestampSeconds: 75,
          timestampLabel: "01:15",
          topic: "Dot Product",
          notesMarkdown: "Defined as $u \\cdot v$.",
          questions: [{ question: "Compute (1,0).(0,1)", solution: "0" }]
        }
      ]
    };

    const md = lectureToMarkdown(record);
    expect(md).toContain("# Linear Algebra Lec 1");
    expect(md).toContain("Source: https://www.youtube.com/watch?v=vid123");
    expect(md).toContain("## [01:15] Dot Product");
    expect(md).toContain("**Q1:** Compute (1,0).(0,1)");
    expect(md).toContain("**Solution:** 0");
  });
});
