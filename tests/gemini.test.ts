import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { analyzeWithGemini, chatWithGemini, evaluateWithGemini } from "@/lib/server/gemini";
import type { Snapshot } from "@/lib/server/github";
import type { Analysis, AssistantMessage, Evaluation, StoredSession } from "@/types";

const path = "src/deck.ts";
const code = "export function draw(deck: string[]) {\n  return deck.pop();\n}";
const snapshot: Snapshot = { tree: [path], truncated: false, files: [{ path, code }] };
const analysis: Analysis = {
  projectSummary: { purpose: "Draw a card", architecture: "One function", techStack: ["TypeScript"] },
  questions: ["Which card?", "Empty deck?", "Mutation?", "Time cost?", "Return type?"].map(
    (questionText, i) => ({
      id: "q" + (i + 1),
      questionText,
      targetFile: path,
      startLine: 1,
      codeSnippet: code,
      focusArea: "Arrays",
      expectedKeyPoints: ["pop removes the last element", "empty arrays yield undefined"],
    }),
  ),
};
const session: StoredSession = {
  ...analysis,
  id: "test-session",
  repo: "example/cards",
  difficulty: "College Viva",
  questionCount: 5,
  sample: false,
  createdAt: new Date(0).toISOString(),
  secondsPerQuestion: 90,
  questionStartedAt: null,
  report: null,
  answers: analysis.questions.map(({ id }) => ({
    questionId: id,
    text: "The last card",
    timedOut: false,
  })),
};
const evaluation: Evaluation = {
  feedback: session.questions.map(({ id }) => ({
    questionId: id,
    score: 60,
    strengths: ["Identified the card"],
    missed: ["No empty-deck case"],
    idealAnswer: "The last card, or undefined when the deck is empty.",
  })),
};
const messages: AssistantMessage[] = [{ role: "user", text: "Can you help me?" }];

interface WireBody {
  contents: { parts: { text: string }[] }[];
  systemInstruction: { parts: { text: string }[] };
  generationConfig: {
    responseMimeType: string;
    responseJsonSchema: { type: string; required: string[]; properties: Record<string, unknown> };
  };
}

// Keep the real SDK's serialization, API errors and response parsing in the test.
// Replace only fetch. No personal keys, Google Cloud identity or network needed.
function transport(t: TestContext, ...responses: Response[]) {
  for (const name of ["GEMINI_API_KEY", "GEMINI_MODEL", "GOOGLE_API_KEY", "GOOGLE_GENAI_USE_VERTEXAI"]) {
    const original = process.env[name];
    delete process.env[name];
    t.after(() => {
      if (original === undefined) delete process.env[name];
      else process.env[name] = original;
    });
  }
  process.env.GEMINI_API_KEY = "mock-only";
  const requests: { url: string; method: string; body: WireBody }[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push({ url: request.url, method: request.method, body: await request.json() });
    const next = responses.shift();
    if (!next) throw new Error("Unexpected SDK request");
    return next;
  });
  return requests;
}

function result(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return Response.json({
    candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
  });
}

function inspect(request: ReturnType<typeof transport>[number], fields: string[]) {
  assert.equal(request.method, "POST");
  assert.match(new URL(request.url).pathname, /\/models\/gemini-helium:generateContent$/);
  const { generationConfig, contents, systemInstruction } = request.body;
  assert.equal(generationConfig.responseMimeType, "application/json");
  const schema = generationConfig.responseJsonSchema;
  assert.equal(schema.type, "object");
  assert.doesNotMatch(
    JSON.stringify(schema),
    /"(?:\$schema|minLength|maxLength|exclusiveMinimum|exclusiveMaximum)":/,
  );
  assert.deepEqual([...schema.required].sort(), fields.sort());
  const payload: unknown = JSON.parse(contents[0].parts[0].text);
  return { payload, schema, system: systemInstruction.parts[0].text };
}

test("analysis sends the file tree, sampled source and structured rubric to Gemini Helium", async (t) => {
  const requests = transport(t, result(analysis));
  const steps: number[] = [];
  const actual = await analyzeWithGemini(snapshot, session.difficulty, 5, (step) => steps.push(step));
  assert.deepEqual(actual, analysis);
  assert.deepEqual(steps, [3]);
  assert.equal(requests.length, 1);
  const { payload, schema } = inspect(requests[0], ["projectSummary", "questions"]);
  assert.deepEqual(payload, { ...snapshot, difficulty: session.difficulty, count: 5 });
  assert.match(JSON.stringify(schema.properties.questions), /expectedKeyPoints/);
  assert.match(JSON.stringify(schema.properties.questions), /"minimum":1\b/);
});

test("analysis retries an ungrounded snippet only once, then fails closed", async (t) => {
  const invented = structuredClone(analysis);
  invented.questions[0].codeSnippet = "return deck.shift();";
  const requests = transport(t, result(invented), result(analysis), result(invented), result(invented));
  const analyze = () => analyzeWithGemini(snapshot, session.difficulty, 5, () => {});
  assert.deepEqual(await analyze(), analysis);
  assert.equal(requests.length, 2);
  await assert.rejects(analyze(), { status: 502, code: "INVALID_MODEL_RESULT" });
  assert.equal(requests.length, 4);
});

test("analysis retries malformed JSON and schema errors once but never retries provider errors", async (t) => {
  const incomplete = { ...analysis, questions: analysis.questions.slice(0, 4) };
  const requests = transport(
    t,
    result("broken JSON"),
    result(analysis),
    result(incomplete),
    result(incomplete),
    Response.json({ error: { code: 429 } }, { status: 429 }),
  );
  const steps: number[] = [];
  const analyze = () => analyzeWithGemini(snapshot, session.difficulty, 5, (n) => steps.push(n));
  assert.deepEqual(await analyze(), analysis);
  assert.deepEqual(steps, [3]);
  await assert.rejects(analyze(), { code: "INVALID_MODEL_RESULT" });
  await assert.rejects(analyze(), { code: "MODEL_LIMIT" });
  assert.equal(requests.length, 5);
});

test("evaluation sends saved answers and hidden grading points, then validates the score bounds", async (t) => {
  const invalid = structuredClone(evaluation);
  invalid.feedback[0].score = 101;
  const requests = transport(t, result(evaluation), result(invalid));
  assert.deepEqual(await evaluateWithGemini(session), evaluation);
  const { payload, schema } = inspect(requests[0], ["feedback"]);
  const { difficulty, projectSummary, questions, answers } = session;
  assert.deepEqual(payload, { difficulty, projectSummary, questions, answers });
  assert.match(JSON.stringify(schema.properties.feedback), /idealAnswer/);
  await assert.rejects(evaluateWithGemini(session), { status: 502, code: "INVALID_MODEL_RESULT" });
});

test("tutor distinguishes setup, timed hints and post-viva coaching even with a zero score", async (t) => {
  const requests = transport(
    t,
    result({ text: " Setup " }),
    result({ text: "Hint" }),
    result({ text: "Review" }),
  );
  const { expectedKeyPoints: _, ...question } = session.questions[0];
  const active = { projectSummary: session.projectSummary, question };
  const review = { ...active, score: 0, feedback: evaluation.feedback[0] };
  assert.equal(await chatWithGemini(messages), "Setup");
  assert.equal(await chatWithGemini(messages, active), "Hint");
  assert.equal(await chatWithGemini(messages, review), "Review");
  const [setup, hint, report] = requests.map((request) => inspect(request, ["text"]));
  assert.deepEqual(setup.payload, { messages });
  assert.deepEqual(hint.payload, { messages, context: active });
  assert.match(hint.system, /do not give a full solution/i);
  assert.deepEqual(report.payload, { messages, context: review });
  assert.match(report.system, /explain feedback/i);
});

test("missing API configuration stops before any SDK request", async (t) => {
  const requests = transport(t);
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(chatWithGemini(messages), { status: 503, code: "KEY_REQUIRED" });
  assert.equal(requests.length, 0);
});

test("malformed or empty model output results in a verification error", async (t) => {
  transport(t, result("broken JSON"), result({ text: " " }), Response.json({ candidates: [] }));
  for (let i = 0; i < 3; i++) {
    await assert.rejects(chatWithGemini(messages), { status: 502, code: "INVALID_MODEL_RESULT" });
  }
});

test("SDK access, quota and outage errors map to actionable application errors", async (t) => {
  const failures = [
    [400, 502, "MODEL_ACCESS"],
    [401, 502, "MODEL_ACCESS"],
    [403, 502, "MODEL_ACCESS"],
    [404, 502, "MODEL_ACCESS"],
    [429, 429, "MODEL_LIMIT"],
    [503, 502, "MODEL_UNAVAILABLE"],
  ] as const;
  const requests = transport(
    t,
    ...failures.map(([status]) =>
      Response.json({ error: { code: status, message: "provider-only detail" } }, { status }),
    ),
  );
  for (const [, status, code] of failures) {
    await assert.rejects(chatWithGemini(messages), { status, code });
  }
  assert.equal(requests.length, failures.length);
});
