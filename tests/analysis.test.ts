import assert from "node:assert/strict";
import test from "node:test";
import type { Analysis, Evaluation, StoredSession } from "@/types";
import { analysisSchema, groundedAnalysis } from "@/lib/server/gemini";
import {
  fetchSnapshot,
  githubError,
  parseRepository,
  selectSources,
  SOURCE_LIMIT,
  type Snapshot,
} from "@/lib/server/github";
import { buildReport } from "@/lib/server/grading";

const repo = { owner: "demo-team", repo: "task_flow.v2" };

test("repository URLs normalize whitespace, a trailing slash and the clone suffix", () => {
  assert.deepEqual(parseRepository(" HTTPS://GitHub.com/demo-team/task_flow.v2.git/ "), repo);
  assert.deepEqual(parseRepository("https://github.com/demo-team/task_flow.v2"), repo);
});

test("only HTTPS GitHub repository roots are accepted", () => {
  for (const bad of [
    "",
    "owner/repo",
    "http://github.com/a/b",
    "https://github.com.example.org/a/b",
    "https://github.com@elsewhere.org/a/b",
    "https://github.com/a",
    "https://github.com/a/..",
    "https://github.com/a/.git",
    "https://github.com/a/b/tree/main",
    "https://github.com/a/b?q=1",
    "https://github.com/a/b%2Fc",
    "https://github.com/-a/b",
    "https://github.com/a/" + "b".repeat(101),
  ]) {
    assert.throws(() => parseRepository(bad), { status: 400, code: "INVALID_URL" }, bad);
  }
});

const blob = (path: string) => ({ path, sha: "sha-" + path, type: "blob", size: 120 });

test("source selection excludes generated files, dependency folders, lockfiles, assets and secrets", () => {
  const keep = ["package.json", "src/main.tsx", "src/lib/db.py", "db/query.sql", "Cargo.toml"];
  const skip = [
    "node_modules/lib/index.js",
    ".git/scripts/hook.sh",
    "app/dist/index.js",
    "BUILD/app.ts",
    "lib/vendor/foo.py",
    "package-lock.json",
    "yarn.lock",
    "src/styles.css",
    "logo.svg",
    "public/photo.png",
    "credentials.json",
    "src/secrets.ts",
    ".env.local",
    "bundle.min.js",
    "types.d.ts",
    "lib/generated/api.ts",
    "bad\npath.ts",
    "tests/fixture/main.ts",
  ];
  const selected = selectSources([
    ...[...skip, ...keep].map(blob),
    { ...blob("src/huge.ts"), size: 120001 },
    { ...blob("empty.ts"), size: 0 },
    { ...blob("symlink.ts"), mode: "120000" },
    { ...blob("tree.ts"), type: "tree" },
    { ...blob("missing.ts"), sha: undefined },
  ]);
  assert.deepEqual(selected.map((entry) => entry.path).sort(), keep.sort());
  assert.equal(selected[0].path, "src/main.tsx");
});

test("selection ranks other layers above a long sequence of sibling files", () => {
  const siblings = Array.from({ length: 10 }, (_, i) => blob("src/services/service" + i + ".ts"));
  const selected = selectSources([...siblings, blob("db/users.sql")]);
  const position = selected.findIndex((entry) => entry.path === "db/users.sql");
  assert.ok(position >= 0 && position < siblings.length);
});

test("GitHub rate limits are distinguished from an inaccessible repository and a bad token", () => {
  for (const error of [
    { status: 429 },
    { status: 403, response: { headers: { "retry-after": "60" } } },
    { status: 403, response: { headers: { "x-ratelimit-remaining": "0" } } },
  ]) {
    assert.equal(githubError(error).status, 429);
    assert.equal(githubError(error).code, "GITHUB_LIMIT");
  }
  for (const status of [403, 404, 451]) {
    assert.equal(githubError({ status }).code, "REPO_UNAVAILABLE");
  }
  assert.equal(githubError({ status: 401 }).code, "GITHUB_AUTH");
  assert.equal(githubError({ status: 409 }).code, "EMPTY_REPO");
  assert.equal(githubError(new Error("offline")).code, "GITHUB_ERROR");
});

// Supply just the three Octokit methods used by ingestion. No HTTP client is created.
function mockGitHub(files: Record<string, string>, visibility = "public") {
  const trees: unknown[] = [];
  const blobs: string[] = [];
  const client = {
    repos: {
      async get(input: unknown) {
        assert.deepEqual(input, repo);
        return {
          data: {
            owner: { login: "canonical" },
            name: "tasks",
            default_branch: "develop",
            visibility,
            private: visibility === "private",
          },
        };
      },
    },
    git: {
      async getTree(input: unknown) {
        trees.push(input);
        return { data: { tree: Object.keys(files).map(blob), truncated: false } };
      },
      async getBlob(input: { file_sha: string }) {
        const path = input.file_sha.slice("sha-".length);
        blobs.push(path);
        return { data: { encoding: "base64", content: Buffer.from(files[path]).toString("base64") } };
      },
    },
  } as unknown as Parameters<typeof fetchSnapshot>[2];
  return { client, trees, blobs };
}

test("a non-public repository is rejected before fetching the tree or any blobs", async () => {
  for (const visibility of ["private", "internal"]) {
    const { client, trees, blobs } = mockGitHub({ "src/main.ts": "example" }, visibility);
    await assert.rejects(
      fetchSnapshot(repo, () => {}, client),
      { status: 404, code: "REPO_UNAVAILABLE" },
    );
    assert.deepEqual(trees, []);
    assert.deepEqual(blobs, []);
  }
});

test("ingestion reads the canonical default branch recursively and keeps only readable source", async () => {
  const { client, trees, blobs } = mockGitHub({
    "src/main.ts": "const x = 3;\r\nconsole.log(x);",
    "src/data.ts": "one\0two",
    "src/empty.ts": "  ",
    "src/packed.js": "x".repeat(2001),
    "dist/index.js": "compiled",
    "assets/banner.png": "image",
    "node_modules/lib/index.ts": "unwanted",
  });
  const progress: number[] = [];
  const snapshot = await fetchSnapshot(repo, (step) => progress.push(step), client);
  assert.deepEqual(trees, [{ owner: "canonical", repo: "tasks", tree_sha: "develop", recursive: "1" }]);
  assert.deepEqual(blobs.sort(), ["src/data.ts", "src/empty.ts", "src/main.ts", "src/packed.js"]);
  assert.deepEqual(progress, [1]);
  assert.deepEqual(snapshot.files, [{ path: "src/main.ts", code: "const x = 3;\nconsole.log(x);" }]);
});

test("ingestion rejects repositories containing only manifests or unreadable blobs", async () => {
  const { client } = mockGitHub({ "package.json": "{}", "main.py": "\0" });
  await assert.rejects(
    fetchSnapshot(repo, () => {}, client),
    { status: 422, code: "NO_CODE" },
  );
});

test("ingestion bounds file count, source size and tree length", async () => {
  const paths = Array.from({ length: 650 }, (_, i) => "src/module" + i + ".ts");
  const small = mockGitHub(Object.fromEntries(paths.map((path) => [path, "export {};"])));
  const snapshot = await fetchSnapshot(repo, () => {}, small.client);
  assert.equal(snapshot.files.length, 14);
  assert.equal(small.blobs.length, 14);
  assert.equal(snapshot.tree.length, 600);
  assert.equal(snapshot.truncated, true);

  const large = mockGitHub(
    Object.fromEntries(paths.slice(0, 20).map((path) => [path, "// content\n".repeat(2000)])),
  );
  const { files } = await fetchSnapshot(repo, () => {}, large.client);
  assert.ok(files.every((file) => file.code.length <= 7400));
  const used = files.reduce((total, file) => total + file.code.length, 0);
  assert.ok(used <= SOURCE_LIMIT && used > SOURCE_LIMIT - 200);
});

const path = "src/board.ts";
const snapshot: Snapshot = {
  tree: [path, "other.ts"],
  truncated: false,
  files: [
    {
      path,
      code: "export function last(items: string[]) {\n  const i = items.length - 1;\n  return items[i];\n}",
    },
  ],
};
function analysis(): Analysis {
  return {
    projectSummary: {
      purpose: "Read the last item",
      architecture: "One module",
      techStack: ["TypeScript"],
    },
    questions: ["Runtime?", "Space?", "Empty input?", "Return type?", "Alternative?"].map(
      (questionText, i) => ({
        id: "model-id",
        questionText,
        startLine: 42,
        targetFile: path,
        codeSnippet: "const i = items.length - 1;\r\nreturn items[i];",
        focusArea: i < 2 ? "Cost" : "Behavior",
        expectedKeyPoints: ["Reason about the code"],
      }),
    ),
  };
}

test("grounding restores original indentation, line numbers and deterministic question IDs", () => {
  const { questions } = groundedAnalysis(analysis(), snapshot, 5);
  assert.deepEqual(
    questions.map((q) => q.id),
    ["q1", "q2", "q3", "q4", "q5"],
  );
  assert.equal(questions[0].startLine, 2);
  assert.equal(questions[0].codeSnippet, "  const i = items.length - 1;\n  return items[i];");
});

test("grounding rejects duplicates, invented excerpts, unsampled paths and incorrect counts", () => {
  const invalid = { code: "INVALID_MODEL_RESULT", status: 502 };
  assert.throws(() => groundedAnalysis(analysis(), snapshot, 10), invalid);
  for (const change of [
    { questionText: "   SPACE? " },
    { codeSnippet: "return items.pop();" },
    { codeSnippet: "   " },
    { targetFile: "other.ts" },
  ]) {
    const result = analysis();
    Object.assign(result.questions[0], change);
    assert.throws(() => groundedAnalysis(result, snapshot, 5), invalid);
  }
  const noRubric = analysis();
  noRubric.questions[0].expectedKeyPoints = [];
  assert.equal(analysisSchema.safeParse(noRubric).success, false);
});

function gradingFixture(): { session: StoredSession; result: Evaluation } {
  const grounded = groundedAnalysis(analysis(), snapshot, 5);
  const session: StoredSession = {
    ...grounded,
    id: "test",
    repo: "demo/board",
    difficulty: "College Viva",
    questionCount: 5,
    sample: false,
    createdAt: new Date(0).toISOString(),
    secondsPerQuestion: 60,
    questionStartedAt: null,
    answers: grounded.questions.map(({ id }, index) => ({
      questionId: id,
      text: index === 2 ? "   " : "An answer",
      timedOut: false,
    })),
    report: null,
  };
  const result = {
    feedback: grounded.questions.map(({ id }, i) => ({
      questionId: id,
      score: [81, 90, 100, 56, 91][i],
      strengths: ["good"],
      missed: [],
      idealAnswer: "Ideal",
    })),
  };
  return { session, result };
}

test("reports align shuffled feedback by ID, zero blank answers and average per question", () => {
  const { session, result } = gradingFixture();
  result.feedback.reverse();
  const report = buildReport(session, result);
  assert.deepEqual(
    report.feedback.map((item) => item.score),
    [81, 90, 0, 56, 91],
  );
  assert.deepEqual(report.feedback[2].strengths, []);
  assert.ok(report.feedback[2].missed.length > 0);
  assert.equal(report.score, 64);
  assert.deepEqual(report.categories, [
    { category: "Behavior", score: 49 },
    { category: "Cost", score: 86 },
  ]);
});

test("reports reject missing, duplicate and invalid scores", () => {
  const invalid = { status: 502, code: "INCOMPLETE_FEEDBACK" };
  const { session, result } = gradingFixture();
  assert.throws(() => buildReport(session, { feedback: result.feedback.slice(1) }), invalid);
  for (const score of [-1, 101, 4.5, NaN]) {
    result.feedback[0].score = score;
    assert.throws(() => buildReport(session, result), invalid);
  }
  result.feedback[0] = result.feedback[1];
  assert.throws(() => buildReport(session, result), invalid);
});
