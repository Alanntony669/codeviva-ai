import assert from "node:assert/strict";
import test from "node:test";
import { sampleAnalysis, sampleEvaluation, sampleHint } from "../src/lib/server/sample";
import { difficulties, type Answer } from "../src/types";

function answer(questionId: string, text: string): Answer {
  return { questionId, text, timedOut: false };
}

for (const difficulty of difficulties) {
  test(`${difficulty} has distinct questions, targeted hints and no public marking guide`, () => {
    const { questions } = sampleAnalysis(difficulty, 10);
    assert.equal(questions.length, 10);
    assert.equal(new Set(questions.map((q) => q.id)).size, 10);
    assert.equal(new Set(questions.map((q) => q.questionText)).size, 10);
    assert.equal(new Set(questions.map(sampleHint)).size, 10);
    const short = sampleAnalysis(difficulty, 5);
    assert.deepEqual(short.questions, questions.slice(0, 5));
    assert.equal(new Set(short.questions.map((q) => q.focusArea)).size, 5);
    for (const { expectedKeyPoints, ...question } of questions) {
      assert.ok(question.codeSnippet.length && question.startLine > 0);
      assert.ok(expectedKeyPoints.every((point) => !sampleHint(question).includes(point)));
    }
  });

  test(`${difficulty} scores blank responses at zero and recognises all model answers`, () => {
    const { questions } = sampleAnalysis(difficulty, 10);
    const blank = sampleEvaluation(questions, [answer("q1", "   \n ")]).feedback;
    assert.equal(blank.length, questions.length);
    for (const [index, feedback] of blank.entries()) {
      assert.equal(feedback.score, 0);
      assert.deepEqual(feedback.missed, questions[index].expectedKeyPoints);
      assert.deepEqual(feedback.strengths, []);
    }
    const ideal = blank.map((item) => answer(item.questionId, item.idealAnswer)).reverse();
    for (const result of sampleEvaluation(questions, ideal).feedback) {
      assert.equal(result.score, 100, `${result.questionId}: ${result.missed.join(", ")}`);
      assert.deepEqual(result.missed, []);
    }
  });
}

test("difficulty changes the prompt and marking depth for each snippet", () => {
  const sets = difficulties.map((difficulty) => sampleAnalysis(difficulty, 10).questions);
  for (const index of sets[0].keys()) {
    assert.equal(new Set(sets.map((set) => set[index].questionText)).size, 3);
    assert.deepEqual(
      sets.map((set) => set[index].expectedKeyPoints.length),
      [2, 3, 4],
    );
  }
});

test("copying a question and snippet does not earn keyword credit", () => {
  const { questions } = sampleAnalysis("Junior Dev Interview", 10);
  const answers = questions.map((q) => answer(q.id, [q.questionText, q.codeSnippet].join("\n")));
  assert.ok(sampleEvaluation(questions, answers).feedback.every((item) => item.score === 0));
});

test("partial responses earn credit once per point, unrelated responses receive none", () => {
  const { questions } = sampleAnalysis("College Viva", 5);
  const results = sampleEvaluation(questions, [
    answer("q1", "MAP creates a new array. A new array!"),
    answer("q2", "I need to study more."),
  ]).feedback;
  assert.equal(results[0].score, 50);
  assert.deepEqual(results[0].strengths, [questions[0].expectedKeyPoints[0]]);
  assert.deepEqual(results[0].missed, [questions[0].expectedKeyPoints[1]]);
  assert.equal(results[1].score, 0);
});
