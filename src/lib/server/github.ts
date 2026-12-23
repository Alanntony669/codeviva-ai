import { Octokit } from "@octokit/rest";
import { AppError } from "./errors";
import { settings } from "./settings";

export interface SourceFile {
  path: string;
  code: string;
}
export interface Snapshot {
  tree: string[];
  truncated: boolean;
  files: SourceFile[];
}
interface Entry {
  path?: string;
  type?: string;
  sha?: string;
  size?: number;
  mode?: string;
}
export interface Repository {
  owner: string;
  repo: string;
}
export const SOURCE_LIMIT = 60000;
const MAX_FILES = 14;
const fileExt =
  /\.(?:[cm]?[jt]sx?|py|java|c|cc|cpp|cxx|cs|h|hpp|go|rs|rb|php|kt|kts|swift|scala|sql|prisma|graphql|vue|svelte|dart|lua|ex|exs|r|sh|zig|sol|fs|hs|clj|astro|html|toml)$/i;
const skipped =
  /(?:^|\/)(?:\.[^/]+|node_modules|__pycache__|vendor|deps|venv|dist|build|out|coverage|target|generated|migrations\/meta|bin|obj|pods|public\/assets|assets|third[_-]party|bundles?|fixtures?|__snapshots__)(?:\/|$)/i;
const manifest =
  /(?:^|\/)(?:package\.json|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|composer\.json|Gemfile|Dockerfile|pubspec\.yaml)$/i;

export function parseRepository(input: string): Repository {
  const m = /^https:\/\/github\.com\/([a-z\d](?:[a-z\d-]{0,37}[a-z\d])?)\/([a-z\d._-]{1,104})\/?$/i.exec(
    input.trim(),
  );
  const repo = m?.[2]?.replace(/\.git$/i, "");
  if (!m || !repo || /^\.+$/.test(repo) || repo.length > 100) {
    throw new AppError(
      400,
      "Enter the root URL of a public repository, like https://github.com/owner/repo.",
      "INVALID_URL",
    );
  }
  return { owner: m[1], repo };
}

export function isSource(path: string): boolean {
  return (
    path.length <= 300 &&
    !skipped.test(path) &&
    !/(?:^|\/)(?:secrets?|credentials?|private[_-]?key|service[_-]?account|environment|env|id_rsa)(?:[._-]|$)|(?:\.min|\.bundle|\.generated|\.lock|\.d)\.|(?:^|\/)lock\.|-lock\.|\.lock$|[\x00-\x1f]/i.test(
      path,
    ) &&
    (fileExt.test(path) || manifest.test(path))
  );
}
function priority(path: string): number {
  let score = 20 - path.split("/").length;
  if (/^(src|app|server|lib|backend|frontend|api)\//i.test(path)) score += 6;
  if (/(?:^|\/)(index|app|main|server|router|routes|page|schema|auth|db|models?)\./i.test(path))
    score += 10;
  if (
    /(?:^|\/)(controllers?|services?|routes?|api|store|models?|hooks?|repositories|core)\//i.test(path)
  )
    score += 6;
  if (/(test|demo|examples?|stories|docs?|spec)[./]/i.test(path)) score -= 15;
  if (manifest.test(path)) score += 8;
  if (path.endsWith(".html")) score -= 7;
  return score;
}
export function selectSources(entries: Entry[]) {
  const eligible = entries.flatMap((e) =>
    e.type === "blob" &&
    e.mode !== "120000" &&
    e.path &&
    e.sha &&
    (e.size ?? 1) > 0 &&
    (e.size ?? 1) <= 120000 &&
    isSource(e.path)
      ? [{ path: e.path, sha: e.sha, rank: priority(e.path) }]
      : [],
  );
  eligible.sort((a, b) => b.rank - a.rank || a.path.localeCompare(b.path));
  const grouped = new Map<string, number>();
  // Favor different layers of the project before taking siblings from a large folder.
  for (const file of eligible) {
    const dir = file.path.split("/").slice(0, -1).join("/");
    const key = manifest.test(file.path) ? "[manifest]" : dir;
    const count = grouped.get(key) ?? 0;
    grouped.set(key, count + 1);
    file.rank -= count * (key === "[manifest]" ? 18 : 4);
  }
  return eligible.sort((a, b) => b.rank - a.rank);
}

export function githubError(err: unknown): AppError {
  const e = err as { status?: number; response?: { headers?: Record<string, string> } };
  const headers = e?.response?.headers;
  if (
    e?.status === 429 ||
    (e?.status === 403 && (headers?.["x-ratelimit-remaining"] === "0" || headers?.["retry-after"]))
  ) {
    const reset = Number(headers?.["x-ratelimit-reset"]) * 1000;
    const wait =
      reset > Date.now() ? " in about " + Math.ceil((reset - Date.now()) / 60000) + " min" : " later";
    return new AppError(
      429,
      "GitHub rate limit reached. Try again" + wait + " or configure a GitHub token.",
      "GITHUB_LIMIT",
    );
  }
  if (e?.status === 401)
    return new AppError(502, "GitHub rejected the configured token. Check GITHUB_TOKEN.", "GITHUB_AUTH");
  if (e?.status === 409)
    return new AppError(
      422,
      "This repository appears to be empty. Choose a repository with source code.",
      "EMPTY_REPO",
    );
  if ([404, 403, 451].includes(e?.status ?? 0))
    return new AppError(
      404,
      "Repository unavailable. Check the URL and make sure the repository is public.",
      "REPO_UNAVAILABLE",
    );
  return new AppError(
    502,
    "Couldn’t reach GitHub. Check your connection and try again.",
    "GITHUB_ERROR",
  );
}

export async function fetchSnapshot(
  repo: Repository,
  progress: (step: number) => void,
  client = new Octokit({
    auth: settings().githubToken || undefined,
    // A single deadline covers repository metadata, the tree and all blob batches.
    request: { signal: AbortSignal.timeout(45_000) },
  }),
): Promise<Snapshot> {
  try {
    const { data: info } = await client.repos.get({ ...repo });
    if (info.private || (info.visibility && info.visibility !== "public"))
      throw githubError({ status: 404 });
    const canonical = { owner: info.owner.login, repo: info.name };
    const { data } = await client.git.getTree({
      ...canonical,
      tree_sha: info.default_branch,
      recursive: "1",
    });
    progress(1);
    const selected = selectSources(data.tree);
    const files: SourceFile[] = [];
    let remaining = SOURCE_LIMIT;
    // Permit a few replacement reads for binary, minified or empty files.
    const queue = selected.slice(0, MAX_FILES + 6);
    let clipped = false;
    for (let i = 0; i < queue.length && remaining >= 200 && files.length < MAX_FILES;) {
      const batch = queue.slice(i, i + Math.min(3, MAX_FILES - files.length));
      i += batch.length;
      const group = await Promise.all(
        batch.map(async ({ path, sha }) => {
          const blob = (await client.git.getBlob({ ...canonical, file_sha: sha })).data;
          if (blob.encoding !== "base64") return null;
          const code = Buffer.from(blob.content, "base64").toString("utf8").replace(/\r\n?/g, "\n");
          if (
            !code.trim() ||
            /[\x00\ufffd]/.test(code) ||
            code.split("\n").some((line) => line.length > 2000)
          )
            return null;
          return { path, code };
        }),
      );
      for (const f of group) {
        if (!f || remaining < 200) continue;
        const limit = Math.min(remaining, manifest.test(f.path) ? 2400 : 7400);
        let code = f.code.slice(0, limit);
        if (f.code.length > limit) {
          clipped = true;
          const boundary = code.lastIndexOf("\n");
          if (boundary <= 0) continue;
          code = code.slice(0, boundary);
        }
        files.push({ path: f.path, code });
        remaining -= code.length;
      }
    }
    if (!files.some((f) => !manifest.test(f.path))) {
      throw new AppError(
        422,
        "No readable source files were found. Try a project with application code.",
        "NO_CODE",
      );
    }
    const tree: string[] = [];
    let length = 0;
    for (const { path } of selected) {
      if (tree.length >= 600 || length + path.length > 22000) break;
      tree.push(path);
      length += path.length;
    }
    return { tree, truncated: data.truncated || clipped || files.length < selected.length, files };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw githubError(error);
  }
}
