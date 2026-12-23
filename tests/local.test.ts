import assert from "node:assert/strict";
import test from "node:test";
import { localAnalysis, localEvaluation, localHint } from "@/lib/server/local";
import { difficulties } from "@/types";
import type { Snapshot } from "@/lib/server/github";

function fixture(files: Record<string, string>): Snapshot {
  return {
    tree: Object.keys(files),
    truncated: false,
    files: Object.entries(files).map(([path, code]) => ({ path, code })),
  };
}
const snapshot = fixture({
  "src/board.tsx": [
    'import React from "react";',
    "export function Board() {",
    "  const [tasks, setTasks] = useState([]);",
    "  if (!tasks.length) return null;",
    "  const open = tasks.filter(task => !task.done);",
    "  return open.map(task => task.id);",
    "}",
  ].join("\n"),
  "db/open.sql": "SELECT id FROM tasks WHERE done = false;",
  "worker.py":
    "async def run():\n    jobs = await get_jobs()\n    for job in jobs:\n        try:\n            execute(job)\n        except IOError:\n            raise",
  "package.json": '{"name": "dashboard"}',
});

for (const difficulty of difficulties) {
  test(difficulty + " produces distinct questions using only exact lines and hints", () => {
    const { questions, projectSummary } = localAnalysis(snapshot, difficulty, 10);
    assert.equal(questions.length, 10);
    assert.equal(new Set(questions.map((q) => q.id)).size, 10);
    assert.equal(new Set(questions.map((q) => q.questionText)).size, 10);
    assert.equal(new Set(questions.map((q) => q.targetFile)).size, 3);
    assert.match(projectSummary.purpose, /local practice/i);
    assert.match(projectSummary.architecture, /src/);
    assert.ok(
      ["TypeScript", "Python", "SQL", "React"].every((label) =>
        projectSummary.techStack.includes(label),
      ),
    );
    assert.ok(questions.some((q) => q.questionText.includes("get_jobs")));
    assert.ok(questions.some((q) => q.focusArea === "Database" && q.questionText.includes("tasks")));
    for (const { expectedKeyPoints, ...question } of questions) {
      const file = snapshot.files.find((f) => f.path === question.targetFile)!;
      const start = question.startLine - 1;
      const count = question.codeSnippet.split("\n").length;
      assert.ok(start >= 0 && count > 0 && count <= 8);
      assert.equal(
        file.code
          .split("\n")
          .slice(start, start + count)
          .join("\n"),
        question.codeSnippet,
      );
      assert.ok(localHint(question).length > 10);
      assert.equal(expectedKeyPoints.length, difficulty === "College Viva" ? 2 : 3);
    }
  });

  test(difficulty + " grades by question id and recognises its own study answers", () => {
    for (const input of [snapshot, fixture({ "main.py": 'print("Hello")' })]) {
      const { questions } = localAnalysis(input, difficulty, 10);
      const blank = localEvaluation(questions, []).feedback;
      assert.ok(blank.every((f) => f.score === 0 && !f.strengths.length && f.missed.length));
      const answers = blank
        .map((f) => ({ questionId: f.questionId, text: f.idealAnswer, timedOut: false }))
        .reverse();
      for (const row of localEvaluation(questions, answers).feedback) {
        assert.equal(row.score, 100, row.questionId + ": " + row.missed.join(", "));
      }
    }
  });
}

test("a tiny script supports 5 or 10 different prompts and ignores comments", () => {
  const tiny = fixture({ "hello.py": "# throw Exception()\n\nprint('Hi')" });
  for (const count of [5, 10] as const) {
    const { questions } = localAnalysis(tiny, "College Viva", count);
    assert.equal(new Set(questions.map((q) => q.questionText)).size, count);
    assert.ok(
      questions.every((q) => q.questionText.includes("hello.py:3") && q.questionText.includes("print")),
    );
  }
});

test("multiline queries and branches refer to source identifiers", () => {
  const data = fixture({
    "users.sql": "SELECT\n  id, name\nFROM accounts\nWHERE active = true;",
    "main.ts": "if (!profile.active) return false;",
  });
  const { questions } = localAnalysis(data, "College Viva", 5);
  assert.match(questions.find((q) => q.focusArea === "Database")!.questionText, /accounts/);
  assert.match(questions.find((q) => q.focusArea === "Branches")!.questionText, /profile\.active/);
});

test("a partial answer earns one point and copying code earns none", () => {
  const { questions } = localAnalysis(
    fixture({ "service.ts": "const user = await getProfile();" }),
    "College Viva",
    5,
  );
  const [first, second] = questions;
  assert.match(first.questionText, /getProfile/);
  const result = localEvaluation(questions, [
    { questionId: first.id, text: "This pauses the current function.", timedOut: false },
    { questionId: second.id, text: second.codeSnippet, timedOut: false },
  ]);
  assert.equal(result.feedback[0].score, 50);
  assert.equal(result.feedback[1].score, 0);
});

test("empty and manifest-only inputs provide actionable local practice errors", () => {
  for (const data of [
    fixture({}),
    fixture({ "package.json": "{}", "app.ts": "// if (1) {}\n/* await fn() */" }),
  ]) {
    assert.throws(() => localAnalysis(data, "College Viva", 5), { code: "LOCAL_SOURCE", status: 422 });
  }
});
