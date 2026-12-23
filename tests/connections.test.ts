import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { settings, supabaseConfig, type Settings } from "@/lib/server/settings";
import { checkConnections } from "@/lib/server/connections";
import { POST } from "@/app/api/connections/route";

const config: Settings = {
  geminiKey: "mock-ai-only",
  model: "gemini-helium",
  githubToken: "mock-git-only",
  supabaseUrl: "https://testproject.supabase.co",
  publishableKey: "sb_publishable_testOnly",
  secretKey: "sb_secret_testOnly",
};

function useLocal(t: TestContext) {
  const prev = process.env.CODEVIVA_LOCAL_SETUP;
  process.env.CODEVIVA_LOCAL_SETUP = "1";
  t.after(() => {
    if (prev === undefined) delete process.env.CODEVIVA_LOCAL_SETUP;
    else process.env.CODEVIVA_LOCAL_SETUP = prev;
  });
}

test("the local server reloads saved settings and sends only public Supabase fields", (t) => {
  useLocal(t);
  const dir = mkdtempSync(join(tmpdir(), "viva-settings-"));
  const path = join(dir, ".env.local");
  t.mock.method(process, "cwd", () => dir);
  writeFileSync(path, "GEMINI_API_KEY=\n");
  t.after(() => {
    unlinkSync(path);
    rmdirSync(dir);
  });
  assert.equal(settings().geminiKey, "");
  writeFileSync(path, "GEMINI_API_KEY=next-value\n");
  assert.equal(settings().geminiKey, "next-value");
  assert.deepEqual(supabaseConfig(config), { url: config.supabaseUrl, key: config.publishableKey });
  const legacy = (role: string) =>
    "header." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".signature";
  assert.throws(() => supabaseConfig({ ...config, publishableKey: config.secretKey }), /publishable/);
  assert.throws(
    () => supabaseConfig({ ...config, publishableKey: legacy("service_role") }),
    /publishable/,
  );
  assert.throws(() => supabaseConfig({ ...config, secretKey: config.publishableKey }), /secret/);
  assert.throws(
    () => supabaseConfig({ ...config, supabaseUrl: "https://test.supabase.co.example.com" }),
    /project URL/,
  );
  assert.equal(
    supabaseConfig({ ...config, publishableKey: legacy("anon"), secretKey: legacy("service_role") })
      ?.key,
    legacy("anon"),
  );
});

test("connection tests are local only and reject requests from another site", async (t) => {
  useLocal(t);
  const post = (host: string, origin: string) =>
    POST(new Request("http://127.0.0.1/api/connections", { method: "POST", headers: { host, origin } }));
  assert.equal((await post("example.com", "https://example.com")).status, 404);
  assert.equal((await post("localhost:3000", "https://example.com")).status, 403);
  process.env.CODEVIVA_LOCAL_SETUP = "0";
  assert.equal((await post("localhost:3000", "http://localhost:3000")).status, 404);
});

test("provider checks only request metadata, detect unsafe access and never echo secrets", async (t) => {
  let safe = true;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    calls.push(url.hostname);
    assert.equal(req.method, "GET");
    if (url.hostname === "api.github.com")
      return Response.json({ resources: { core: { remaining: 57 } } });
    if (url.hostname === "generativelanguage.googleapis.com") {
      assert.match(url.pathname, /\/models\/gemini-helium$/);
      return Response.json({
        name: "models/gemini-helium",
        supportedGenerationMethods: ["generateContent"],
      });
    }
    assert.equal(url.origin, config.supabaseUrl);
    if (url.pathname === "/auth/v1/settings") return Response.json({ external: { email: true } });
    assert.equal(url.pathname, "/rest/v1/viva_sessions");
    assert.equal(url.searchParams.get("limit"), "0");
    if (safe && req.headers.get("apikey") === config.publishableKey)
      return Response.json({ message: "access denied" }, { status: 401 });
    return Response.json([]);
  });
  const result = await checkConnections(config);
  assert.equal(calls.length, 5);
  assert.deepEqual(
    Object.values(result).map((x) => x.state),
    ["ready", "ready", "ready"],
  );
  assert.doesNotMatch(JSON.stringify(result), /mock-|sb_secret|testOnly/);
  safe = false;
  assert.equal((await checkConnections(config)).supabase.state, "error");
  calls.length = 0;
  const missing = await checkConnections({ ...config, geminiKey: "", publishableKey: "" });
  assert.equal(missing.gemini.state, "missing");
  assert.equal(missing.supabase.state, "missing");
  assert.deepEqual(calls, ["api.github.com"]);
});
