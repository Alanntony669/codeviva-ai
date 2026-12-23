import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createServerClient } from "@supabase/ssr";
import type { SessionSummary, StoredSession } from "@/types";
import { buildReport } from "@/lib/server/grading";
import { sampleAnalysis, sampleEvaluation } from "@/lib/server/sample";
import {
  advanceSession,
  createSession,
  getSession,
  listSessions,
  saveSession,
  sessionCreator,
} from "@/lib/server/store";

type Row = {
  id: string;
  owner_id: string;
  revision: number;
  summary: SessionSummary;
  payload: StoredSession;
};

test("Supabase saves reports across sign-ins, isolates accounts and rejects stale writes", async (t) => {
  const url = "https://testproject.supabase.co";
  const key = "sb_publishable_testOnly";
  const secret = "sb_secret_testOnly";
  for (const [name, value] of Object.entries({
    CODEVIVA_LOCAL_SETUP: "0",
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
    SUPABASE_SERVICE_ROLE_KEY: secret,
  })) {
    const old = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    });
  }

  const cookies = new Map<string, string>();
  const getAll = () => Array.from(cookies, ([name, value]) => ({ name, value }));
  const next = require("next/headers") as typeof import("next/headers");
  t.mock.method(next, "cookies", async () => ({
    get: (name: string) => getAll().find((cookie) => cookie.name === name),
    getAll,
    set: (name: string, value: string) => cookies.set(name, value),
  }));

  // Exercise the real Auth cookie and PostgREST clients. Only their HTTP transport is simulated.
  const alice = { id: randomUUID(), email: "alice@example.invalid" };
  const bob = { id: randomUUID(), email: "bob@example.invalid" };
  let user = alice;
  let schemaReady = false;
  let verified = 0;
  const rows = new Map<string, Row>();
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const { origin, pathname, searchParams } = new URL(request.url);
    assert.equal(origin, url);
    const { method, headers } = request;
    if (pathname.startsWith("/auth/v1/")) {
      assert.equal(headers.get("apikey"), key);
      if (pathname === "/auth/v1/token") {
        assert.equal((await request.json()).email, user.email);
        return Response.json({
          access_token: "access-" + user.id,
          refresh_token: "refresh-" + user.id,
          token_type: "bearer",
          expires_in: 3600,
          user,
        });
      }
      assert.equal(pathname, "/auth/v1/user");
      assert.equal(headers.get("authorization"), "Bearer access-" + user.id);
      verified++;
      return Response.json(user);
    }

    assert.equal(pathname, "/rest/v1/viva_sessions");
    assert.equal(headers.get("apikey"), secret);
    if (method === "POST") {
      const row: Row = await request.json();
      assert.equal(row.owner_id, user.id);
      assert.equal(row.revision, 0);
      rows.set(row.id, row);
      return new Response(null, { status: 201 });
    }
    assert.equal(searchParams.get("owner_id"), "eq." + user.id);
    const select = searchParams.get("select");
    if (searchParams.get("limit") === "0") {
      assert.equal(select, "id,owner_id,created_at,revision,summary,payload");
      if (!schemaReady) return Response.json({ code: "PGRST205" }, { status: 404 });
      return Response.json([]);
    }
    const owned = [...rows.values()].filter((row) => row.owner_id === user.id);
    if (select === "summary") return Response.json(owned.map(({ summary }) => ({ summary })));
    const row = owned.find((item) => searchParams.get("id") === "eq." + item.id);
    if (!row) return Response.json([]);
    if (method === "PATCH") {
      if (searchParams.get("revision") !== "eq." + row.revision) return Response.json([]);
      const update = await request.json();
      assert.equal(update.revision, row.revision + 1);
      Object.assign(row, update);
      return Response.json([{ id: row.id }]);
    }
    assert.equal(select, "payload");
    return Response.json([{ payload: row.payload }]);
  });

  async function signIn(account: typeof alice) {
    cookies.clear();
    user = account;
    const client = createServerClient(url, key, {
      cookies: {
        getAll,
        setAll: (updates) => updates.forEach(({ name, value }) => cookies.set(name, value)),
      },
    });
    const { error } = await client.auth.signInWithPassword({
      email: account.email,
      password: "test-only",
    });
    assert.ifError(error);
    assert.ok(cookies.size);
  }

  await signIn(alice);
  await assert.rejects(sessionCreator(), { code: "STORAGE_ERROR" });
  assert.ok(verified > 0, "Supabase Auth must verify the user before accessing storage");
  schemaReady = true;
  const session: StoredSession = {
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
    ...sampleAnalysis("College Viva", 5),
  };
  await createSession(session);
  assert.deepEqual(await getSession(session.id), session);
  const started = advanceSession(session, { start: true });
  await signIn(bob);
  assert.deepEqual(await listSessions(), []);
  await assert.rejects(getSession(session.id), { status: 404 });
  await assert.rejects(saveSession(started), { status: 409 });

  await signIn(alice);
  await saveSession(started);
  await assert.rejects(saveSession(started), { code: "SESSION_CONFLICT" });
  let current = started;
  for (const question of session.questions) {
    current = advanceSession(current, {
      questionId: question.id,
      text: question.expectedKeyPoints.join(" "),
      timedOut: false,
    });
    await saveSession(current);
  }
  const report = buildReport(current, sampleEvaluation(current.questions, current.answers));
  await saveSession({ ...current, report });
  await signIn(alice);
  assert.deepEqual(await getSession(session.id), { ...current, report });
  const history = await listSessions();
  assert.equal(history.length, 1);
  assert.equal(history[0].answered, session.questionCount);
  assert.equal(history[0].score, report.score);
  assert.equal(rows.get(session.id)?.revision, session.questionCount + 2);
});
