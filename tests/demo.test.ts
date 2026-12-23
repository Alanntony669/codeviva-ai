import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { POST } from "@/app/api/demo/route";
import { GET as account, POST as updateAccount } from "@/app/api/account/route";
import { buildReport } from "@/lib/server/grading";
import { sampleAnalysis, sampleEvaluation } from "@/lib/server/sample";
import { getSession, listSessions, sessionCreator } from "@/lib/server/store";
import type { HistoryResponse, StoredSession } from "@/types";

const request = (body = {}) =>
  new Request("http://localhost/api/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("demo refuses supplied owners or scores", async () => {
  assert.equal((await POST(request({ owner: "example", score: 100 }))).status, 400);
});

test("demo history has seven reproducible graded reports and stays isolated from guest history", async (t) => {
  const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
  });
  const next = require("next/headers") as typeof import("next/headers");
  const values = new Map<string, string>();
  const jar = {
    get: (key: string) => (values.has(key) ? { value: values.get(key) } : undefined),
    set: (key: string, value: string, options: { httpOnly: boolean }) => {
      if (key === "codeviva-preview") assert.equal(options.httpOnly, true);
      values.set(key, value);
    },
    delete: (key: string) => values.delete(key),
  };
  t.mock.method(next, "cookies", async () => jar);
  t.mock.method(next, "headers", async () => new Headers());

  const real: StoredSession = {
    ...sampleAnalysis("College Viva", 5),
    id: randomUUID(),
    repo: "demo/taskflow",
    difficulty: "College Viva",
    questionCount: 5,
    sample: true,
    createdAt: new Date().toISOString(),
    secondsPerQuestion: 90,
    questionStartedAt: null,
    answers: [],
    report: null,
  };
  await (
    await sessionCreator()
  )(real);
  const originalGuest = values.get("codeviva-guest");
  assert.ok(originalGuest);
  const response = await POST(request());
  assert.equal(response.status, 200);
  const history: HistoryResponse = await response.json();
  assert.ok(values.get("codeviva-preview"));
  assert.equal((await (await account()).json()).account.mode, "demo");
  assert.equal(values.get("codeviva-guest"), originalGuest);
  assert.equal(history.sessions.length, 7);
  assert.equal(new Set(history.sessions.map((s) => s.id)).size, 7);
  assert.equal(new Set(history.sessions.map((s) => s.difficulty)).size, 3);
  assert.deepEqual(
    history.sessions.map((s) => s.score),
    [85, 78, 74, 67, 60, 50, 40],
  );
  for (const item of history.sessions) {
    assert.equal(item.repo, "demo/taskflow");
    assert.equal(item.sample, true);
    assert.equal(item.answered, item.questionCount);
    const age = Date.now() - Date.parse(item.createdAt);
    assert.ok(age >= 0 && age < 14 * 86_400_000);
    const session = await getSession(item.id);
    assert.equal(session.report?.score, item.score);
    assert.equal(session.report?.feedback.length, item.questionCount);
    assert.deepEqual(
      session.report,
      buildReport(session, sampleEvaluation(session.questions, session.answers)),
    );
  }
  await assert.rejects(getSession(real.id), { status: 404 });
  const repeats = await Promise.all([POST(request()), POST(request())]);
  for (const repeat of repeats) assert.deepEqual(await repeat.json(), history);

  const exit = await updateAccount(
    new Request("http://localhost/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "exitDemo" }),
    }),
  );
  assert.equal(exit.status, 200);
  assert.ok(!values.has("codeviva-preview"));
  assert.deepEqual(await getSession(real.id), real);
  assert.deepEqual(
    (await listSessions()).map((s) => s.id),
    [real.id],
  );
  await assert.rejects(getSession(history.sessions[0].id), { status: 404 });
});
