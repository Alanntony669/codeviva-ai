import {
  difficulties,
  type Analysis,
  type Answer,
  type Difficulty,
  type Evaluation,
  type GradedQuestion,
  type Question,
  type QuestionCount,
} from "@/types";

// This fixture and its marking guide belong on the server. Only the current
// prompt and snippet are public. Each level adds one concept to the checklist.
type Criterion = [concept: string, match: RegExp, ...alsoMatch: RegExp[]];
type Trio<T> = [T, T, T];
interface Exercise {
  targetFile: string;
  startLine: number;
  focusArea: string;
  codeSnippet: string;
  prompts: Trio<string>;
  hint: string;
  explanations: Trio<string>;
  criteria: [Criterion, Criterion, Criterion, Criterion];
}

const exercises: Exercise[] = [
  {
    targetFile: "src/hooks/useTasks.ts",
    startLine: 24,
    focusArea: "State Management",
    codeSnippet: `function toggleTask(id: string) {
  setTasks(current =>
    current.map(task =>
      task.id === id
        ? { ...task, done: !task.done }
        : task
    )
  );
}`,
    prompts: [
      "How does toggleTask change one task’s status without mutating the original list?",
      "How does toggleTask update one task immutably? Why pass a function to setTasks when two clicks happen quickly?",
      "Walk through two queued toggles. How do the updater and object references affect correctness and rendering cost on a large board?",
    ],
    hint: "Trace the two branches of the ternary with task IDs A and B. Which objects would still compare equal by reference?",
    explanations: [
      "map creates a new array. For the matching ID, the spread copies the task and !task.done flips its status. Other tasks keep their original references.",
      "Each functional updater reads the latest pending state, so two queued toggles of the same task cancel out.",
      "The scan still costs O(n), but stable references let memoized rows skip rendering when their other props are unchanged.",
    ],
    criteria: [
      [
        "A new array preserves the original list.",
        /\bmap\b|new (?:array|list)|immutab|does(?:n't| not) mutate|without mutat/,
        /new|unchanged|original|immutab|mutat|copy|fresh/,
      ],
      [
        "The matching task is copied with its done flag inverted.",
        /spread|cop(?:y|ie)|clone|new (?:task|object)|\.\.\./,
        /flip|invert|toggl|negat|!task|done|opposite/,
      ],
      [
        "A functional update sees the latest queued state.",
        /latest|previous|pending|stale|queued|prior state/,
      ],
      [
        "Stable references can save row renders even though the scan is linear.",
        /memo|render/,
        /o\(n\)|linear|scan|every (?:row|task)/,
      ],
    ],
  },
  {
    targetFile: "db/queries/list_tasks.sql",
    startLine: 8,
    focusArea: "Data Access",
    codeSnippet: `SELECT id, title, created_at
FROM tasks
WHERE project_id = $1
  AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT 20;`,
    prompts: [
      "What does this query return? Why does the sort include id as well as created_at?",
      "How does this page through tasks with equal creation times, and which values should the client send for the next page?",
      "Explain this cursor, including tied timestamps and the next request. Which index would help large projects, and why?",
    ],
    hint: "Imagine 25 tasks were created in the same second. Sketch the last row of page one and the first row of page two.",
    explanations: [
      "It returns up to 20 earlier tasks in one project, newest first. The unique id breaks ties when timestamps are equal.",
      "Use the last row’s created_at and id as the next cursor. The strict tuple comparison excludes the boundary row.",
      "A composite index on (project_id, created_at DESC, id DESC) matches the equality filter and ordering, so PostgreSQL can seek to the boundary and stop after 20 rows.",
    ],
    criteria: [
      [
        "One page contains up to 20 tasks in descending order.",
        /20|twenty/,
        /earlier|older|newest|desc|recent/,
      ],
      [
        "A unique ID breaks ties between equal timestamps.",
        /\bties?\b|equal|same time|same created|deterministic|unique|tiebreak/,
      ],
      [
        "The last row supplies both parts of the next cursor.",
        /last|final|boundary|20th/,
        /created_at|time/,
        /\bid\b/,
      ],
      [
        "The index starts with project_id and continues with the ordered pair.",
        /index/,
        /project_id.{0,30}created_at.{0,30}\bid\b/,
      ],
    ],
  },
  {
    targetFile: "src/api/archiveTask.ts",
    startLine: 14,
    focusArea: "Authorization",
    codeSnippet: `export async function archiveTask(
  taskId: string, session: Session
) {
  const result = await db.query(
    \`UPDATE tasks SET archived = true
     WHERE id = $1 AND owner_id = $2
     RETURNING id\`,
    [taskId, session.userId]
  );
  return result.rowCount === 1;
}`,
    prompts: [
      "Assume the session is verified. Whose tasks can this function archive, and what happens if a different user owns the task?",
      "How does the owner check work? Explain a false result and why the user ID comes from a verified session instead of the request body.",
      "Explain the ownership rule, identity source and ambiguous false result. What race does combining the check and write avoid?",
    ],
    hint: "Try a valid task ID with a session belonging to someone else. Trace the WHERE clause before looking at rowCount.",
    explanations: [
      "Only the signed-in owner can archive the task. A different owner or missing ID matches zero rows, so the function returns false.",
      "The verified session identifies the caller. A client could forge an owner ID in the request body.",
      "One atomic update tests ownership at write time, avoiding a gap where ownership could change after a separate check.",
    ],
    criteria: [
      ["The task must belong to the signed-in owner.", /\bown|belong|their (?:own )?task/],
      [
        "A mismatched owner updates no rows and returns false.",
        /false|zero rows|no rows|0 rows|nothing|won't update|no change/,
      ],
      [
        "A verified session avoids trusting a user-supplied ID.",
        /session|authenticated|verified/,
        /forg|spoof|client|trust|tamper|fake|body/,
      ],
      [
        "The write and ownership check are atomic.",
        /atomic|race|between|gap|time of check|toctou|single (?:query|statement)/,
      ],
    ],
  },
  {
    targetFile: "src/lib/deadlines.ts",
    startLine: 6,
    focusArea: "Edge Cases",
    codeSnippet: `export function isOverdue(
  task: Task,
  now = Date.now()
) {
  if (task.done || !task.dueAt) return false;
  return Date.parse(task.dueAt) < now;
}`,
    prompts: [
      "Which tasks can be overdue, and what does isOverdue return at the exact deadline?",
      "Explain the early return and deadline boundary. How would you test this function without waiting for the clock?",
      "Design deterministic boundary tests for completed, undated and due tasks. How should the API handle invalid or ambiguous date strings?",
    ],
    hint: "Pass a fixed value for now. Try a task due one millisecond before it, at it and one millisecond after it.",
    explanations: [
      "Completed tasks and tasks with no deadline return false. An open task is overdue only when its due time is strictly before now, so equality returns false.",
      "Inject a fixed now and test just before, exactly at and just after the deadline, plus both early returns.",
      "An invalid date parses to NaN and silently compares false. Validate at the API boundary and require a timestamp with UTC or an explicit offset.",
    ],
    criteria: [
      [
        "Completed and undated tasks are excluded.",
        /done|complet|open|finish/,
        /no (?:due|date|deadline)|missing|null|undated|!task|has a (?:date|deadline|due)|without/,
      ],
      [
        "The strict comparison excludes the exact deadline.",
        /equal|exact|strict|before|less than|<|past/,
        /false|not overdue|exclude|only|isn't overdue/,
      ],
      [
        "A fixed clock makes boundary tests deterministic.",
        /inject|fixed|mock|pass in|freeze|constant|fake clock|supply/,
        /now|time|clock/,
      ],
      [
        "Validate dates and require an explicit time zone.",
        /nan|invalid|reject|validat/,
        /utc|time ?zone|offset|iso 8601/,
      ],
    ],
  },
  {
    targetFile: "src/lib/board.ts",
    startLine: 18,
    focusArea: "Complexity",
    codeSnippet: `export function buildColumns(
  columns: Column[], tasks: Task[]
) {
  return columns.map(column => ({
    ...column,
    tasks: tasks.filter(task =>
      task.columnId === column.id
    )
  }));
}`,
    prompts: [
      "For c columns and n tasks, how often does filter scan the tasks? What is the total time complexity?",
      "What is the cost of the repeated filter for c columns and n tasks? How could you avoid repeated scans?",
      "Analyze the repeated filtering for c columns and n tasks. Propose a faster implementation, including its time and space costs.",
    ],
    hint: "Count predicate calls on a board with 4 columns and 100 tasks. Then think about how a lookup keyed by columnId would change that count.",
    explanations: [
      "Each column scans all n tasks once. That is c full scans, or O(c × n) time.",
      "Group tasks by columnId in a Map in one pass, then look up each column’s bucket, defaulting to an empty array.",
      "With average constant-time map access this takes O(n + c) time and O(n + c) space for buckets, references and output.",
    ],
    criteria: [
      [
        "Every column triggers a full task scan.",
        /each column|every column|per column|c (?:times|full|scans)|once for each|one (?:scan|pass) for/,
      ],
      [
        "Total work is the product of columns and tasks.",
        /o\([cnm]\s*[×*·x]?\s*[cnm]\)|c [*×x] n|columns (?:times|multiplied by|×|\*) tasks|c times n/,
      ],
      [
        "Group by column ID once and reuse the buckets.",
        /group|bucket|index|dictionary|hash ?map|lookup|a map|new map/,
        /column|tasks/,
      ],
      [
        "The indexed version takes linear time and space.",
        /o\([ncm]\s*\+\s*[ncm]\)|linear/,
        /space|memory|storage/,
      ],
    ],
  },
  {
    targetFile: "src/hooks/useSearch.ts",
    startLine: 12,
    focusArea: "State Management",
    codeSnippet: `useEffect(() => {
  let active = true;
  searchTasks(query).then(results => {
    if (active) setResults(results);
  });
  return () => {
    active = false;
  };
}, [query]);`,
    prompts: [
      "When does this effect run, and why check active before updating the search results?",
      "What happens if the second query finishes before the first? Explain the cleanup and whether it stops the older request.",
      "Explain the effect lifecycle for overlapping searches. What work is wasted, and how would you add cancellation without showing spurious errors?",
    ],
    hint: "Draw two timelines for searches A and B. Write down the value of each effect’s own active flag when its promise resolves.",
    explanations: [
      "The effect runs on mount and whenever the query changes. Cleanup sets the old flag to false, so stale results cannot replace newer results.",
      "The older request still runs. The flag only ignores its result.",
      "Pass an AbortController signal to the fetch and abort in cleanup. Ignore AbortError, but surface real failures for the active query.",
    ],
    criteria: [
      [
        "Changing the query creates a fresh effect.",
        /query|search|input/,
        /mount|chang|new|next|each|depend|second/,
      ],
      [
        "Cleanup prevents stale results from replacing fresh ones.",
        /cleanup|false|inactive|active/,
        /old|stale|previous|out of order|first|earlier/,
      ],
      [
        "The flag does not cancel the network request.",
        /still (?:runs|completes|continues|finish)|continues|not (?:cancel|stop|abort)|doesn't (?:cancel|stop|abort)|only ignore/,
      ],
      [
        "Abort the fetch and distinguish cancellation from failure.",
        /abortcontroller|signal/,
        /aborterror|cancel.*error|error.*cancel|real (?:error|failure)/,
      ],
    ],
  },
  {
    targetFile: "db/queries/project_totals.sql",
    startLine: 3,
    focusArea: "Data Access",
    codeSnippet: `SELECT p.id, COUNT(t.id) AS open_tasks
FROM projects p
LEFT JOIN tasks t
  ON t.project_id = p.id
  AND t.done = false
WHERE p.owner_id = $1
GROUP BY p.id;`,
    prompts: [
      "What does an empty project show in this result? Why count t.id instead of using COUNT(*)?",
      "Explain the count for a project with no open tasks. What would change if t.done = false moved into WHERE?",
      "Explain how the join and count preserve empty projects. Compare a WHERE filter and propose an alternative that also returns completed counts.",
    ],
    hint: "Write the row produced by the left join for one project with no matching tasks. Compare the value of p.id with t.id.",
    explanations: [
      "The left join retains each owned project and fills missing task fields with NULL. COUNT(t.id) ignores NULL and returns zero, while COUNT(*) would count the placeholder as one.",
      "Moving the condition into WHERE would remove projects with no open tasks because the filter rejects their rows.",
      "Join all tasks and apply COUNT(t.id) FILTER (WHERE t.done = false) and a second filtered count for true. Both counts then share one grouping.",
    ],
    criteria: [
      [
        "A left join preserves the project with zero open tasks.",
        /left (?:outer )?join|retain|preserv|include|keep|show|return/,
        /zero|\b0\b/,
      ],
      [
        "COUNT(t.id) skips NULL while COUNT(*) counts the placeholder.",
        /null/,
        /one|\b1\b|all rows|placeholder|count\(\*\)|every row/,
      ],
      [
        "A WHERE condition can drop projects with no matching tasks.",
        /where/,
        /drop|remov|exclude|filter out|lose|disappear|inner join|reject/,
      ],
      [
        "Conditional aggregates can compute both counts in one grouping.",
        /filter\s*\(|case when|conditional (?:count|aggregate)|filtered count/,
      ],
    ],
  },
  {
    targetFile: "src/components/ProjectMenu.tsx",
    startLine: 31,
    focusArea: "Authorization",
    codeSnippet: `function ProjectMenu({ project }: Props) {
  const canInvite = project.role === "admin";
  return canInvite ? (
    <button onClick={() => invite(project.id)}>
      Invite teammate
    </button>
  ) : null;
}`,
    prompts: [
      "Who sees this button? Is hiding it enough to control who can invite teammates?",
      "What does canInvite control? Explain how the invite API should check the action even if the button is hidden.",
      "Explain the client and server checks. If an admin is demoted while this menu is open, how should the API and UI respond?",
    ],
    hint: "Think about what happens if a teammate’s role changes while the page is open. Which component knows the current role?",
    explanations: [
      "Only an admin sees the button. Hiding it is not enough because the client can call the API independently of the UI.",
      "The server should verify the signed-in user’s admin membership for that project before creating the invitation.",
      "Recheck current membership at write time. If the role was revoked, refuse the invite with 403 and refresh the cached role so the menu updates.",
    ],
    criteria: [
      ["The button appears only for admins.", /admin/],
      [
        "Hiding a button does not enforce permission.",
        /not enough|isn't enough|insufficient|can (?:still )?(?:send|call|request)|direct|bypass|client.side only|ui only|no,? (?:hiding|this|it)/,
      ],
      [
        "The server verifies the caller’s role for this project.",
        /server|api|backend/,
        /verif|check|validat|enforce/,
        /project|membership/,
      ],
      [
        "Deny the stale request and refresh the displayed role.",
        /403|forbidden|deny|reject|refuse/,
        /refresh|reload|re.?fetch|updat.*(?:role|menu|ui)|invalidat/,
      ],
    ],
  },
  {
    targetFile: "db/queries/rename_task.sql",
    startLine: 5,
    focusArea: "Edge Cases",
    codeSnippet: `UPDATE tasks
SET title = $1,
    version = version + 1
WHERE id = $2
  AND owner_id = $3
  AND version = $4
RETURNING id, title, version;`,
    prompts: [
      "Two tabs rename the same task using version 4. What version does the first successful update return, and what happens to the second update?",
      "Two tabs submit version 4. Explain the result of each write and how the losing tab should recover.",
      "Trace two writes at version 4. How would you recover from stale writes, and what else could an empty result mean?",
    ],
    hint: "Substitute version 4 into the WHERE clause twice. Between attempts, apply the SET clause from the first successful write.",
    explanations: [
      "The first update changes version 4 to 5. The second still expects 4, so it matches no rows and cannot overwrite the first title.",
      "Fetch the latest task and show the conflict so the user can merge or reapply the edit deliberately.",
      "No rows can also mean the task was deleted or belongs to another owner. Verify access before returning any fresh data.",
    ],
    criteria: [
      ["The first write increments version 4 to 5.", /\b5\b|five/, /version|increment|first/],
      [
        "The stale write matches no rows.",
        /no rows|zero rows|0 rows|stale|second.*(?:fail|reject|empty|conflict|nothing)|no match|doesn't match/,
      ],
      [
        "Fetch the latest task and surface the conflict before retrying.",
        /fetch|refresh|reload|read again/,
        /merge|conflict|ask|prompt|user|reapply/,
      ],
      [
        "An empty result can also indicate a missing or inaccessible task.",
        /deleted|missing|not found|another owner|wrong owner|permission|unauthorized|not exist|inaccessible/,
      ],
    ],
  },
  {
    targetFile: "src/lib/activity.ts",
    startLine: 16,
    focusArea: "Complexity",
    codeSnippet: `export function uniqueEvents(events: TaskEvent[]) {
  const seen = new Set<string>();
  return events.filter(event => {
    if (seen.has(event.id)) return false;
    seen.add(event.id);
    return true;
  });
}`,
    prompts: [
      "What output IDs do you get for [A, B, A, C]? How does seen decide which event to keep?",
      "Trace [A, B, A, C]. Which copy survives, and what are the average time and extra space costs?",
      "Explain the output for [A, B, A, C] and the time and space costs. What guarantee changes if a live feed remembers only recent IDs?",
    ],
    hint: "After each filter callback, write down the contents of seen and whether the current event made it into the output.",
    explanations: [
      "The output is [A, B, C]. The Set stores each ID on its first appearance, so filter skips the second A and preserves input order.",
      "Average constant-time lookups give O(n) time and O(u) extra space for u unique IDs, at most O(n).",
      "A bounded window limits memory but may let an old duplicate through once its ID is evicted. The guarantee then holds only within that window.",
    ],
    criteria: [
      ["The resulting order is A, B, C.", /\ba[\s,'\u2019"\-→]+b[\s,'\u2019"\-→]+c\b|\babc\b/],
      [
        "The first occurrence survives because the set tracks seen IDs.",
        /first|second|already|duplicate|repeat/,
        /set|seen|stored|record|remember/,
      ],
      [
        "Expected linear time uses extra storage proportional to unique IDs.",
        /o\(n\)|linear/,
        /space|memory|storage/,
        /unique|o\(u\)|distinct|o\(n\) (?:extra )?space/,
      ],
      [
        "Eviction allows an older duplicate to reappear.",
        /evict|expire|window|old|forget/,
        /duplicate|repeat|reappear|again/,
      ],
    ],
  },
];

export function sampleAnalysis(difficulty: Difficulty, count: QuestionCount): Analysis {
  const level = difficulties.indexOf(difficulty);
  return {
    projectSummary: {
      purpose:
        "Taskflow is a small team board for organizing tasks, tracking deadlines and inviting teammates.",
      techStack: ["React", "TypeScript", "Node.js", "PostgreSQL"],
      architecture:
        "React hooks manage the board and search results. A Node.js API checks project membership and task ownership before writing to PostgreSQL. SQL queries page through tasks and aggregate counts for each project.",
    },
    questions: exercises.slice(0, count).map((exercise, index) => ({
      id: `q${index + 1}`,
      focusArea: exercise.focusArea,
      targetFile: exercise.targetFile,
      codeSnippet: exercise.codeSnippet,
      startLine: exercise.startLine,
      questionText: exercise.prompts[level],
      expectedKeyPoints: exercise.criteria.slice(0, level + 2).map(([point]) => point),
    })),
  };
}

function lookup(question: Question): Exercise {
  const exercise = exercises.find((item) => item.targetFile === question.targetFile);
  if (!exercise) throw new Error("Unknown sample question");
  return exercise;
}

export function sampleHint(question: Question): string {
  return lookup(question).hint;
}

// This is a local keyword checklist, not a semantic assessment. A concept
// earns credit once when every one of its keyword groups is represented.
export function sampleEvaluation(questions: GradedQuestion[], answers: Answer[]): Evaluation {
  const byId = new Map(answers.map((answer) => [answer.questionId, answer.text]));
  return {
    feedback: questions.map((question) => {
      const exercise = lookup(question);
      const level = exercise.prompts.indexOf(question.questionText);
      if (level === -1) throw new Error("Unknown sample prompt");
      const response = (byId.get(question.id) ?? "")
        .replaceAll(question.questionText, "")
        .replaceAll(question.codeSnippet, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
      const strengths: string[] = [];
      const missed: string[] = [];
      const checklist = exercise.criteria.slice(0, level + 2);
      for (const [concept, ...patterns] of checklist) {
        const matched = response && patterns.every((pattern) => pattern.test(response));
        (matched ? strengths : missed).push(concept);
      }
      return {
        questionId: question.id,
        score: Math.round((100 * strengths.length) / checklist.length),
        strengths,
        missed,
        idealAnswer: exercise.explanations.slice(0, level + 1).join(" "),
      };
    }),
  };
}
