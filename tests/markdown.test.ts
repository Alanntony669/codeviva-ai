import assert from "node:assert/strict";
import test from "node:test";
import { type CompletedSession, vivaMarkdown } from "../src/lib/markdown";
import { sampleAnalysis, sampleEvaluation } from "../src/lib/server/sample";
import { buildReport } from "../src/lib/server/grading";
import type { StoredSession } from "../src/types";

function fixture(): CompletedSession {
  const analysis = sampleAnalysis("College Viva", 5);
  const session: StoredSession = {
    ...analysis,
    id: "test",
    sample: true,
    difficulty: "College Viva",
    questionCount: 5,
    repo: "demo/taskflow",
    createdAt: "2026-01-01T00:00:00Z",
    secondsPerQuestion: 90,
    questionStartedAt: null,
    answers: analysis.questions.map((q) => ({
      questionId: q.id,
      text: "private draft",
      timedOut: false,
    })),
    report: null,
  };
  const report = buildReport(session, sampleEvaluation(session.questions, session.answers));
  return { ...session, report };
}

test("cheat sheet includes the overview, every ideal Q&A and no raw answers", () => {
  const session = fixture();
  const text = vivaMarkdown(session);
  assert.match(text, /CodeViva AI/);
  assert.match(text, /local keyword checklist/);
  assert.ok(text.includes(session.projectSummary.purpose));
  assert.ok(text.includes(session.projectSummary.architecture));
  assert.equal(text.match(/#### Ideal answer/g)?.length, 5);
  for (const question of session.questions) assert.ok(text.includes(question.codeSnippet));
  assert.ok(!text.includes("private draft"));
});

test("repository fences stay inside code blocks and generated text cannot introduce markup", () => {
  const session = fixture();
  session.questions[0].codeSnippet = "const a = '```';\n````\n# code";
  session.questions[0].questionText = "<b>test</b>\n## heading";
  session.report.feedback[0].idealAnswer = "![untrusted](https://example.com)\n<script>";
  const text = vivaMarkdown(session);
  assert.ok(text.includes("\n`````ts\n" + session.questions[0].codeSnippet + "\n`````\n"));
  assert.ok(text.includes("&lt;b&gt;test&lt;/b&gt;"));
  assert.doesNotMatch(text, /\n## heading|!\[untrusted\]|<script>/);
});
