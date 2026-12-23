import test from "node:test";
import assert from "node:assert/strict";
import { POST as analyze } from "@/app/api/analyze/route";
import { POST as evaluate } from "@/app/api/evaluate/route";
import { POST as chat } from "@/app/api/assistant/route";
import { GET as history } from "@/app/api/sessions/route";
import { POST as advance, GET as read } from "@/app/api/sessions/[id]/route";
import type { Session, Report } from "@/types";

const req = (payload: unknown, stream = false) =>
  new Request("http://localhost/", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: stream ? "application/x-ndjson" : "application/json",
    },
    body: JSON.stringify(payload),
  });
const setup = { repoUrl: "", difficulty: "Senior Architecture Deep-Dive", questionCount: 10 };

test("analysis rejects unsupported levels, lengths, and non-GitHub URLs before ingestion", async () => {
  for (const payload of [
    { ...setup, repoUrl: "https://example.com/unknown" },
    { ...setup, sample: true, difficulty: "Expert" },
    { ...setup, sample: true, questionCount: 8 },
  ]) {
    const res = await analyze(req(payload));
    assert.equal(res.status, 400);
  }
});

test("streaming analysis through final report keeps grade keys private and rejects early evaluation", async (t) => {
  for (const name of ["GEMINI_API_KEY", "NEXT_PUBLIC_SUPABASE_URL"]) {
    const value = process.env[name];
    delete process.env[name];
    t.after(() => {
      if (value !== undefined) process.env[name] = value;
    });
  }
  let cookie = "";
  const next = require("next/headers") as typeof import("next/headers");
  t.mock.method(next, "cookies", async () => ({
    get: (key: string) => (key === "codeviva-guest" && cookie ? { value: cookie } : undefined),
    set: (_name: string, id: string) => {
      cookie = id;
    },
  }));
  t.mock.method(next, "headers", async () => new Headers());
  const stream = await analyze(req({ ...setup, sample: true }, true));
  const output = await stream.text();
  assert.doesNotMatch(output, /expectedKeyPoints|codeSnippet/);
  const events = output
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(events.slice(0, -1), [{ step: 0 }, { step: 1 }, { step: 2 }, { step: 3 }]);
  const sessionId: string = events.at(-1).sessionId;
  const ctx = { params: Promise.resolve({ id: sessionId }) };
  const session: Session = await (await advance(req({ start: true }), ctx)).json();
  assert.equal(session.questions.length, 10);
  assert.equal(session.secondsPerQuestion, 180);
  assert.doesNotMatch(JSON.stringify(session), /expectedKeyPoints|idealAnswer/);
  const hint = await chat(req({ sessionId, messages: [{ role: "user", text: "Give me a hint" }] }));
  assert.equal((await hint.json()).mode, "guide");
  assert.equal((await evaluate(req({ sessionId }))).status, 409);
  assert.equal((await evaluate(req({ sessionId, answers: [] }))).status, 400);
  for (const q of session.questions) {
    const response = await advance(req({ questionId: q.id, text: "", timedOut: false }), ctx);
    assert.equal(response.status, 200);
  }
  const report: Report = await (await evaluate(req({ sessionId }))).json();
  assert.equal(report.score, 0);
  assert.equal(report.feedback.length, 10);
  assert.ok(report.feedback.every((item) => item.idealAnswer && item.missed.length));
  assert.deepEqual(await (await evaluate(req({ sessionId }))).json(), report);
  assert.equal((await (await history()).json()).sessions[0].score, 0);
  const saved = await (await read(new Request("http://localhost"), ctx)).text();
  assert.doesNotMatch(saved, /expectedKeyPoints/);
  assert.deepEqual(JSON.parse(saved).report, report);
});
