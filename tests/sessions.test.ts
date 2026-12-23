import assert from "node:assert/strict";
import { test } from "node:test";
import type { Answer, StoredSession } from "@/types";
import {
  advanceSession,
  getSession,
  listSessions,
  publicSession,
  saveSession,
  sessionCreator,
} from "@/lib/server/store";
import { GET, POST } from "@/app/api/sessions/[id]/route";

const now = Date.parse("2026-01-01T00:00:00Z");
const base: StoredSession = {
  id: "cb3b900f-1b5e-4a4d-895d-0ec82161dd6d",
  repo: "example/deck",
  difficulty: "College Viva",
  questionCount: 5,
  sample: true,
  createdAt: new Date(now).toISOString(),
  secondsPerQuestion: 60,
  questionStartedAt: null,
  projectSummary: { purpose: "Shuffle a deck", techStack: ["TypeScript"], architecture: "CLI" },
  questions: Array.from({ length: 5 }, (_, index) => ({
    id: String(index),
    questionText: "Which card is drawn?",
    targetFile: "deck.ts",
    codeSnippet: "return deck.pop()",
    focusArea: "Arrays",
    startLine: 5,
    expectedKeyPoints: ["last card"],
  })),
  answers: [],
  report: null,
};
const answer: Answer = { questionId: "0", text: "  The top card. ", timedOut: false };
const started = advanceSession(base, { start: true }, now);

test("the client receives neither grading keys nor their contents", () => {
  const output = JSON.stringify(publicSession(base));
  assert.doesNotMatch(output, /expectedKeyPoints|last card/);
  assert.match(output, /deck\.pop/);
  assert.deepEqual(base.questions[0].expectedKeyPoints, ["last card"]);
});

test("starting a session twice does not buy extra time", () => {
  assert.equal(started.questionStartedAt, base.createdAt);
  assert.equal(advanceSession(started, { start: true }, now + 45000), started);
  assert.equal(base.questionStartedAt, null);
});

test("only the active question accepts answers", () => {
  assert.throws(() => advanceSession(base, answer, now), { status: 409 });
  assert.throws(() => advanceSession(started, { ...answer, questionId: "1" }, now), { status: 409 });
  const next = advanceSession(started, answer, now + 1000);
  assert.deepEqual(next.answers, [{ ...answer, text: "The top card." }]);
  assert.equal(next.questionStartedAt, "2026-01-01T00:00:01.000Z");
  assert.throws(() => advanceSession(next, answer, now + 2000), { code: "SESSION_CONFLICT" });
});

test("auto-submit preserves text during network grace and discards very late input", () => {
  const onDeadline = advanceSession(started, answer, now + 60001);
  assert.deepEqual(onDeadline.answers[0], { ...answer, text: "The top card.", timedOut: true });
  const expired = advanceSession(started, answer, now + 65001);
  assert.deepEqual(expired.answers[0], { ...answer, text: "", timedOut: true });
});

test("skipping all questions ends the timer and prevents extra answers", () => {
  let current = started;
  for (const { id } of base.questions) {
    current = advanceSession(current, { questionId: id, text: "", timedOut: false }, now);
  }
  assert.equal(current.questionStartedAt, null);
  assert.equal(current.answers.length, base.questionCount);
  assert.equal(advanceSession(current, { start: true }), current);
  assert.throws(() => advanceSession(current, answer), { status: 409 });
});

test("the answer route rejects extra fields and oversized answers", async () => {
  for (const value of [
    { ...answer, score: 100 },
    { ...answer, text: "x".repeat(8001) },
  ]) {
    const request = new Request("http://localhost/api/sessions/" + base.id, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    const response = await POST(request, { params: Promise.resolve({ id: base.id }) });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "INVALID_ANSWER");
  }
});

test("guest persistence checks browser ownership and rejects stale writes", async (t) => {
  const env = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  t.after(() => {
    if (env === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = env;
  });
  const next = require("next/headers") as typeof import("next/headers");
  let token = "";
  const jar = {
    get: (key: string) => (key === "codeviva-guest" && token ? { value: token } : undefined),
    set: (_name: string, value: string, options: { httpOnly: boolean }) => {
      assert.equal(options.httpOnly, true);
      token = value;
    },
  };
  t.mock.method(next, "cookies", async () => jar);
  t.mock.method(next, "headers", async () => new Headers());
  const create = await sessionCreator();
  const firstToken = token;
  assert.ok(firstToken, "cookie must be set before streaming starts");
  await create(base);
  const context = { params: Promise.resolve({ id: base.id }) };
  const req = new Request("http://localhost/api/sessions/" + base.id);
  assert.equal((await GET(req, context)).status, 200);
  assert.equal((await listSessions()).length, 1);

  token = "";
  await sessionCreator();
  assert.notEqual(token, firstToken);
  assert.equal((await GET(req, context)).status, 404);
  assert.deepEqual(await listSessions(), []);
  await assert.rejects(saveSession(started), { status: 404 });

  token = firstToken;
  await saveSession(started);
  const copy = await getSession(base.id);
  const tabOne = advanceSession(copy, answer, now);
  const tabTwo = advanceSession(copy, { ...answer, text: "replacement" }, now);
  await saveSession(tabOne);
  await assert.rejects(saveSession(tabTwo), { status: 409 });
  assert.equal((await getSession(base.id)).answers[0].text, "The top card.");
  assert.equal((await listSessions())[0].answered, 1);
});
