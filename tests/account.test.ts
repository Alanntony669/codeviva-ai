import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GET, POST } from "@/app/api/account/route";
import { currentAccount, exitDemo, signIn, signOut, signUp, updateAccount } from "@/lib/account";
import {
  advanceSession,
  createSession,
  getSession,
  listSessions,
  saveSession,
} from "@/lib/server/store";
import { sampleAnalysis } from "@/lib/server/sample";
import type { StoredSession } from "@/types";

const host = "localhost:3000";
const url = "http://" + host + "/api/account";
const profile = { name: "Test User", difficulty: "Junior Dev Interview", questionCount: 10 } as const;
const email = "local@example.com";
const password = "demo-password-for-testing";

// A real temporary SQLite database with simulated browser cookies and local HTTP.
function browser(t: TestContext) {
  const previous = process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  const folder = mkdtempSync(join(tmpdir(), "codeviva-account-"));
  const db = join(folder, ".codeviva", "local.sqlite");
  t.after(() => {
    if (previous !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = previous;
    if (existsSync(db)) unlinkSync(db);
    if (existsSync(join(folder, ".codeviva"))) rmdirSync(join(folder, ".codeviva"));
    rmdirSync(folder);
  });
  t.mock.method(process, "cwd", () => folder);
  const next = require("next/headers") as typeof import("next/headers");
  const headers = new Headers({ host });
  const values = new Map<string, string>();
  t.mock.method(next, "headers", async () => headers);
  t.mock.method(next, "cookies", async () => ({
    get: (key: string) => (values.has(key) ? { value: values.get(key) } : undefined),
    set(key: string, value: string, options: { httpOnly: boolean }) {
      assert.equal(options.httpOnly, true);
      values.set(key, value);
    },
    delete: (key: string) => values.delete(key),
  }));
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    assert.equal(path, "/api/account");
    return init.method === "POST" ? POST(new Request(url, init)) : GET();
  });
  return { values, headers, db };
}

test("local authentication persists user preferences and isolates saved vivas and demo data", async (t) => {
  const { values, db } = browser(t);
  assert.equal(await currentAccount(), null);
  assert.equal(existsSync(db), false);
  const account = await signUp("Student", email.toUpperCase(), password);
  assert.equal(account?.mode, "local");
  assert.equal(account.email, email);
  assert.equal(account.questionCount, 5);
  assert.equal(account.difficulty, "College Viva");
  const token = values.get("codeviva-login");
  assert.ok(token);
  assert.equal(readFileSync(db).includes(password), false);
  assert.equal(readFileSync(db).includes(token), false);
  assert.doesNotMatch(JSON.stringify(await currentAccount()), /salt|password|token/);
  await assert.rejects(signUp("Another", email, password), /already exists/);
  const updated = await updateAccount(profile);
  assert.deepEqual(updated, { ...account, ...profile });
  const session: StoredSession = {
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
  await createSession(session);
  const started = advanceSession(session, { start: true });
  await saveSession(started);
  await assert.rejects(saveSession(started), { status: 409 });
  values.set("codeviva-preview", randomUUID());
  assert.equal((await currentAccount())?.mode, "demo");
  await assert.rejects(updateAccount(profile), /read-only/);
  assert.deepEqual(await listSessions(), []);
  await exitDemo();
  assert.equal(values.get("codeviva-login"), token);
  assert.deepEqual(await currentAccount(), updated);
  assert.deepEqual(await getSession(session.id), started);
  await signOut();
  values.set("codeviva-login", token);
  assert.equal(await currentAccount(), null, "signing out invalidates old tokens");
  assert.deepEqual(await listSessions(), []);
  await assert.rejects(signIn(email, "invalid-password"), /incorrect/);
  await signUp("Second", "second@example.com", password);
  await assert.rejects(getSession(session.id), { status: 404 });
  assert.deepEqual(await listSessions(), []);
  values.set("codeviva-preview", randomUUID());
  assert.deepEqual(await signIn(email, password), updated);
  assert.equal(values.has("codeviva-preview"), false);
  assert.notEqual(values.get("codeviva-login"), token);
  assert.deepEqual(await getSession(session.id), started);
  assert.equal((await listSessions())[0].id, session.id);
});

test("account mutations validate credentials, ownership, local host and browser origin", async (t) => {
  const { db, headers } = browser(t);
  const request = (data: unknown, origin = "http://" + host) =>
    POST(
      new Request(url, {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }),
    );
  const input = { action: "signup", name: "Student", email, password };
  assert.equal((await request({ ...input, password: "short" })).status, 400);
  assert.equal((await request({ ...input, name: " " })).status, 400);
  assert.equal((await request({ ...input, email: "invalid" })).status, 400);
  assert.equal((await request({ action: "update", ...profile, id: randomUUID() })).status, 400);
  assert.equal((await request({ action: "update", ...profile })).status, 401);
  assert.equal((await request(input, "https://other.example")).status, 403);
  headers.set("host", "public.example");
  assert.equal((await request(input, "http://public.example")).status, 403);
  assert.equal(existsSync(db), false);
});
