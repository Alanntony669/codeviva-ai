import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { z } from "zod";
import { difficulties, type HistoryResponse, type StoredSession } from "@/types";
import { AppError, errorResponse, limit, readJson } from "@/lib/server/errors";
import { buildReport } from "@/lib/server/grading";
import { sampleAnalysis, sampleEvaluation } from "@/lib/server/sample";
import { getSession, listSessions, sessionCreator } from "@/lib/server/store";

type DemoSession = StoredSession & { seed?: true; seedIndex?: number };
const repository = "demo/taskflow";

// Later practice attempts explain more of each concept. These are example learner
// responses. The same grader as a regular sample viva computes the actual scores.
const responses = [
  [
    "map gives me a new array with the original list untouched.",
    "I spread the matching task into a copy and flip done.",
    "The updater gets the latest state, so two clicks on the same task cancel out.",
    "The scan costs O(n), but unchanged references let memoized rows skip a render.",
  ],
  [
    "It lists up to 20 tasks from that project, newest first.",
    "The unique ID breaks ties when several records share a timestamp.",
    "I send created_at and id from the last row as my next cursor.",
    "An index on project_id, created_at DESC, id DESC matches that lookup and order.",
  ],
  [
    "Only the owner can archive a task.",
    "If the owner is different or the task is missing the update affects no rows and returns false.",
    "I trust the verified session because a client could fake the ID in the body.",
    "Doing the check in one atomic update prevents a race if ownership changes.",
  ],
  [
    "Completed tasks and those with no deadline are excluded.",
    "The comparison is strict, so equality returns false.",
    "I'd inject a fixed now and check one millisecond before and after the deadline too.",
    "I'd reject invalid timestamps and require an explicit UTC offset.",
  ],
  [
    "It scans all the tasks once for each column.",
    "With c columns and n tasks that's O(c × n).",
    "I'd group tasks by column ID in a map and read each bucket once.",
    "That takes O(n + c) time and space for the groups and result.",
  ],
  [
    "The effect runs on mount and whenever the query changes.",
    "Cleanup makes the old request inactive so its result can't replace a newer one.",
    "The request still runs in the background.",
    "I'd pass an AbortController signal to fetch and abort in cleanup, ignoring only AbortError.",
  ],
  [
    "The left join keeps projects with zero open tasks.",
    "COUNT ignores a NULL task ID while COUNT(*) would count the placeholder row.",
    "Moving that condition to WHERE would remove projects with no matching tasks.",
    "I'd join all tasks and use a filtered count for each status.",
  ],
  [
    "The invite button appears for admins.",
    "Someone could still call the endpoint directly.",
    "The server should verify current membership and the admin role for this project.",
    "If that role was revoked I'd return 403 and refresh the menu.",
  ],
  [
    "The first update increments the version to 5.",
    "The second tab's stale version matches no rows.",
    "I'd fetch the current task and show the conflict so the user can merge changes.",
    "A deleted task or a different owner could also explain the empty result.",
  ],
  [
    "I get A, B, C.",
    "The set remembers the first occurrence, so the repeated A is skipped.",
    "That's O(n) time with O(u) space for the unique IDs.",
    "With a bounded window we might see a duplicate again after eviction.",
  ],
] as const;

const attempts = [
  { days: 13, level: 0, detail: [1, 1, 2, 0, 0] },
  { days: 11, level: 0, detail: [1, 1, 2, 0, 1, 1, 0, 1, 1, 2] },
  { days: 9, level: 0, detail: [2, 1, 1, 1, 1] },
  { days: 7, level: 1, detail: [3, 1, 3, 2, 1] },
  { days: 4, level: 1, detail: [3, 2, 3, 2, 2, 2, 1, 2, 2, 3] },
  { days: 2, level: 2, detail: [4, 3, 4, 3, 3, 3, 2, 3, 3, 3] },
  { days: 0, level: 2, detail: [4, 3, 4, 3, 3, 4, 2, 4, 3, 4] },
] as const;

function completedAttempt(seedIndex: number, now: number): DemoSession {
  const { days, level, detail } = attempts[seedIndex];
  const difficulty = difficulties[level];
  const questionCount = detail.length;
  const analysis = sampleAnalysis(difficulty, questionCount);
  const session: DemoSession = {
    ...analysis,
    id: randomUUID(),
    seed: true,
    seedIndex,
    repo: repository,
    difficulty,
    questionCount,
    sample: true,
    createdAt: new Date(now - days * 86_400_000 - (20 + days * 7) * 60_000).toISOString(),
    secondsPerQuestion: [90, 120, 180][level],
    questionStartedAt: null,
    answers: analysis.questions.map(({ id }, index) => ({
      questionId: id,
      text: responses[index].slice(0, detail[index]).join(" "),
      timedOut: detail[index] === 0,
    })),
    report: null,
  };
  session.report = buildReport(session, sampleEvaluation(session.questions, session.answers));
  return session;
}

async function loadExamples(): Promise<HistoryResponse> {
  const create = await sessionCreator();
  const history = await listSessions();
  const added = new Set<number>();
  for (const summary of history) {
    if (summary.repo !== repository || !summary.sample || summary.score === null) continue;
    const session: DemoSession = await getSession(summary.id);
    if (session.seed && session.seedIndex !== undefined) added.add(session.seedIndex);
    if (added.size === attempts.length) return { sessions: history };
  }
  const now = Date.now();
  for (const index of attempts.keys()) {
    if (!added.has(index)) await create(completedAttempt(index, now));
  }
  return { sessions: await listSessions() };
}

// The store gives this cookie priority over account and regular guest credentials.
// Share in-flight imports only for requests with the same preview identity.
const pending = new Map<string, Promise<HistoryResponse>>();
export async function POST(request: Request) {
  try {
    limit(request, "demo", 8);
    if (!z.strictObject({}).safeParse(await readJson(request)).success) {
      throw new AppError(400, "The demo needs an empty JSON object.", "INVALID_DEMO");
    }
    const jar = await cookies();
    const id = z.uuid().safeParse(jar.get("codeviva-preview")?.value).data ?? randomUUID();
    jar.set("codeviva-preview", id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 86400,
      secure: (await headers()).get("x-forwarded-proto") === "https",
    });
    const result = pending.get(id) ?? loadExamples().finally(() => pending.delete(id));
    pending.set(id, result);
    return Response.json(await result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
