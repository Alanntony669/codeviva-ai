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
import type { Snapshot } from "./github";
import { AppError } from "./errors";

// Local practice is a static reading exercise. Never run the repository or infer
// behavior beyond the construct matched on the selected source line.
type Point = [explanation: string, keyword: RegExp, ...otherKeywords: RegExp[]];
interface Topic {
  area: string;
  match?: RegExp;
  ask: string;
  hint: string;
  points: [Point, Point];
}

// Capture a visible identifier or keyword. Only substitute that token into prose.
const topics: Topic[] = [
  {
    area: "Async",
    match: /\bawait\s+([\w$.]+)/,
    ask: "What happens while waiting for @, and what if it fails?",
    hint: "Separate the code after the await from other work that could run in the meantime.",
    points: [
      ["Await pauses this operation until @ completes.", /pause|suspend|wait|resume|completion|settle/],
      [
        "A failure can propagate to the caller unless it is handled here.",
        /fail|error|reject|exception|throw/,
        /caller|catch|handl|propagat|bubble/,
      ],
    ],
  },
  {
    area: "Database",
    match: /\bselect\b.{1,180}?\bfrom\s+([\w.]+)/i,
    ask: "What determines the columns and rows read from @? How could you check the cost on a large table?",
    hint: "Look at the SELECT list, then find any filter. How would you observe the actual query plan?",
    points: [
      [
        "SELECT specifies the output columns from @ and a WHERE clause, if present, filters rows.",
        /select|columns?|fields?/,
        /where|filter|rows?/,
      ],
      [
        "Inspect the query plan for scans and compare row counts before adding an index.",
        /plan|explain|scan|index/,
      ],
    ],
  },
  {
    area: "React State",
    match: /\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*(?:React\.)?useState\b/,
    ask: "What does @ represent during a render? How should an update use the previous value?",
    hint: "Imagine two updates queued before the next render. Which state does each update read?",
    points: [
      [
        "@ is the state snapshot for this render. Setting state schedules a new render.",
        /snapshot|current|state/,
        /render|update/,
      ],
      [
        "A functional updater receives the latest pending value and avoids reading a stale closure.",
        /updater|function|callback/,
        /previous|latest|pending|stale|prior/,
      ],
    ],
  },
  {
    area: "Iteration",
    match: /\b(for|while|foreach|forEach)\s*(?:\(|\s+\w)/,
    ask: "How would you count the work in this @ loop? What could make a linear estimate wrong?",
    hint: "Count iterations first. Then price a single iteration, including calls hidden inside the body.",
    points: [
      [
        "Count the iterations of the @ loop and sum the work done by the body.",
        /iteration|loop|repeat|times|steps/,
        /cost|work|body|operation/,
      ],
      [
        "One constant-cost step per item is linear. Nested scans or expensive calls can increase that cost.",
        /linear|o\(n\)|constant/,
        /nested|scan|call|inner|expensive/,
      ],
    ],
  },
  {
    area: "Branches",
    match: /\b(if|elif)\s*(?:\(|\s+[\w!])/,
    ask: "How does this @ condition decide which path runs? Which two cases would exercise both outcomes?",
    hint: "Pick a value that satisfies the condition, then change one thing so the same check fails.",
    points: [
      [
        "A true condition takes the @ branch. A false result skips its body.",
        /true|satisf|pass/,
        /false|skip|fail|otherwise/,
      ],
      [
        "Use one input for each outcome and compare the resulting behavior on both paths.",
        /both|each|two|pair/,
        /case|input|outcome|path|branch|result/,
      ],
    ],
  },
  {
    area: "Error Handling",
    match: /\b(catch|except|throw|raise)\b/,
    ask: "What does @ do to the normal path, and what error details would help the caller?",
    hint: "Follow the exceptional path to the nearest matching handler. Consider what context it needs.",
    points: [
      [
        "An exception interrupts normal execution and transfers control to a matching handler if available.",
        /exception|throw|error|fail/,
        /handler|catch|propagat|interrupt|stop|except/,
      ],
      [
        "Keep the original cause and enough operation context to diagnose the failure.",
        /cause|stack|context|message|trace|detail/,
      ],
    ],
  },
  {
    area: "Data Flow",
    match: /\b([\w$.]+)\.filter\s*\(/,
    ask: "For an array, which entries of @ survive filter? What happens if nothing matches?",
    hint: "Trace the predicate for a passing and failing element. Distinguish an empty result from a missing one.",
    points: [
      [
        "Filter keeps entries of @ for which the predicate is truthy.",
        /predicate|condition|callback|test/,
        /true|truthy|pass|match|keep/,
      ],
      ["No matches produce an empty array.", /empty|zero|\[\]/],
    ],
  },
  {
    area: "Transformations",
    match: /\b([\w$.]+)\.map\s*\(/,
    ask: "For a dense array, how would map transform @ and how many outputs would you expect?",
    hint: "Imagine exactly three elements. Trace the callback on each, without adding a separate filtering step.",
    points: [
      [
        "The callback transforms each element of @ into a result.",
        /transform|callback|apply|appli|convert/,
        /element|entry|item|each/,
      ],
      [
        "Mapping a dense array yields one result per element and preserves its length.",
        /one.*per|same.*(?:length|size|number)|preserv.*length|equal.*length/,
      ],
    ],
  },
  {
    area: "Function Design",
    match:
      /\b(?:function|def|fn|func|fun)\s+(\w+)\s*[(<]|\b(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/,
    ask: "How would you document the contract of @ so another developer could use it safely?",
    hint: "Trace a call from the arguments to the return or side effect. Which assumptions does a caller need to know?",
    points: [
      [
        "State what inputs @ accepts, including preconditions and allowed ranges.",
        /argument|parameter|input|range|precondition/,
      ],
      [
        "Describe the return value, observable side effects and possible failures for the caller.",
        /return|result|output|effect/,
        /side effect|error|failure|exception|throw/,
      ],
    ],
  },
  {
    area: "Control Flow",
    match: /\b(return)\b/,
    ask: "What happens to control at this @ statement? How would you check alternatives that bypass it?",
    hint: "Follow the caller back from this statement. Try drawing another path through the enclosing function.",
    points: [
      [
        "A return exits the current function and passes control and any result to the caller after required cleanup.",
        /exit|stop|end|control|finish/,
        /caller|result|value|calling/,
      ],
      [
        "Test any paths that bypass this return for a missing value or a different outcome.",
        /path|branch|alternative|other/,
        /missing|differ|undefined|null|error|outcome/,
      ],
    ],
  },
  {
    area: "Dependencies",
    match: /^\s*(?:from\s+|import\s+(?:.*?\s+from\s+)?["']?|.*?\brequire\(["'])([\w./@-]+)/,
    ask: "What dependency does this introduce on @, and how could you isolate it during a test?",
    hint: "Find where the imported name is used. Think of one controlled substitute for the behavior the caller needs.",
    points: [
      [
        "Resolving @ depends on the imported module and its expected interface being available.",
        /import|module|depend|interface/,
      ],
      [
        "A fake, mock or injected adapter can supply predictable behavior in a focused test.",
        /fake|mock|stub|inject|adapter|substitute/,
      ],
    ],
  },
];

// A small script may have only one expression. Use different review tasks
// on that same expression rather than manufacturing additional source code.
const reviews: Topic[] = [
  {
    area: "Testing",
    ask: "How would you build a repeatable test around @?",
    hint: "Name the setup, the operation to run and the observation that decides pass or fail.",
    points: [
      ["Arrange a fixed input or initial state for @.", /arrange|input|fixed|setup|initial|fixture/],
      [
        "Run the code and assert the expected output or visible effect.",
        /assert|check|expect|verify|compare/,
        /output|effect|result|return/,
      ],
    ],
  },
  {
    area: "Debugging",
    ask: "If @ behaved unexpectedly, how would you narrow down the cause?",
    hint: "Identify one place where inspecting state would separate two possible explanations.",
    points: [
      ["Reproduce the unexpected behavior with a minimal example.", /reproduc|minimal|isolate|smallest/],
      [
        "Inspect values around @ with a breakpoint or trace to find the first divergence.",
        /breakpoint|debugger|trace|log|inspect/,
      ],
    ],
  },
  {
    area: "Maintenance",
    ask: "How could you change @ without accidentally breaking its callers?",
    hint: "Think about what a user of this code observes before and after an edit.",
    points: [
      [
        "Record the current externally visible behavior of @ with a regression test.",
        /test|baseline|snapshot|regression/,
      ],
      [
        "Make a small change and compare the old and new results under the same conditions.",
        /compare|same|old|before|after|unchanged|compatib/,
      ],
    ],
  },
  {
    area: "Performance",
    ask: "How would you tell whether @ is worth optimizing?",
    hint: "Choose a realistic workload and a measurement. What would you compare it against?",
    points: [
      [
        "Profile @ with a representative workload to find its share of total runtime.",
        /profil|measure|benchmark|time|latency/,
      ],
      [
        "Compare repeated measurements against a baseline using the same workload.",
        /repeat|baseline|same|compare/,
      ],
    ],
  },
  {
    area: "Edge Cases",
    ask: "How would you find an edge case involving @?",
    hint: "List assumptions about the data or environment. Change only one assumption.",
    points: [
      [
        "Check assumptions about valid input or the environment around @.",
        /assum|input|environment|state|valid/,
      ],
      [
        "Try an empty, missing or extreme value and check for a defined result or clear error.",
        /empty|missing|extreme|boundary|null|invalid|zero/,
        /result|error|expect|outcome|exception/,
      ],
    ],
  },
  {
    area: "Side Effects",
    ask: "How would you distinguish a pure computation from a side effect near @?",
    hint: "Consider what could change outside the expression even if its value stayed the same.",
    points: [
      [
        "A pure computation returns the same result for the same inputs.",
        /same|deterministic|consistent/,
        /input|argument|output|result/,
      ],
      [
        "Look for changes to external state, output streams or stored data around @.",
        /external|state|stream|writ|mutat|i\/o|print|log/,
      ],
    ],
  },
  {
    area: "Code Review",
    ask: "What evidence would you ask for before approving a change here around @?",
    hint: "Connect the intended change to both an example and a check for unintended effects.",
    points: [
      [
        "Ask for a concrete example of the intended behavior of @.",
        /example|intended|requirement|purpose|reason/,
      ],
      [
        "Review the diff and run tests covering the change and existing behavior.",
        /diff|test|regression|check/,
      ],
    ],
  },
  {
    area: "Portability",
    ask: "How would you check whether @ works in a second environment?",
    hint: "Which language or runtime assumptions would the second environment need to satisfy?",
    points: [
      [
        "Identify runtime versions and dependencies required by @.",
        /version|runtime|depend|library|package/,
      ],
      [
        "Run the same example in both environments and compare the results.",
        /run|test/,
        /same|compare|both|match/,
      ],
    ],
  },
  {
    area: "Observability",
    ask: "What would you observe to diagnose a failure near @?",
    hint: "Pick one signal to count failures and another to explain a specific failure.",
    points: [
      ["Track failures against total attempts to estimate an error rate.", /count|rate|metric|total/],
      ["Use a trace or log to correlate that signal with the operation around @.", /trace|log|correlat/],
    ],
  },
  {
    area: "Documentation",
    ask: "What would make an example of @ useful to a new contributor?",
    hint: "Imagine the reader has a fresh checkout and needs to confirm the example worked.",
    points: [
      [
        "List the setup and a minimal example that exercises @.",
        /setup|example|install|prerequisite|command/,
      ],
      [
        "Include the expected result and explain how to recognize an error.",
        /expect|result|output/,
        /error|fail|diagnos/,
      ],
    ],
  },
];

const extensions: [string, Point][] = [
  [
    "Which regression test would catch a change?",
    ["Keep a regression test that asserts the expected behavior.", /test|assert|fixture|regression/],
  ],
  [
    "How would you investigate a failure?",
    ["Reproduce a failure and inspect a trace or a breakpoint.", /reproduc|trace|log|debug|breakpoint/],
  ],
  [
    "How could you verify your assumptions?",
    [
      "Verify assumptions with concrete examples and compare actual and expected results.",
      /example|compare|verify|expected/,
    ],
  ],
  [
    "What trade-off would you consider before redesigning it?",
    [
      "Compare the benefit against added complexity and ongoing maintenance cost.",
      /trade.?off|complexity|maintain|maintenance|cost|overhead/,
    ],
  ],
  [
    "How would you roll out a change safely?",
    [
      "Stage the change, monitor failures and keep a rollback path.",
      /roll.?back|monitor|canary|stage|flag/,
    ],
  ],
  [
    "How would you evaluate an alternative at scale?",
    [
      "Benchmark both designs under representative load and compare latency or resource usage.",
      /benchmark|load|latency|resource|throughput|memory/,
    ],
  ],
];
const languages: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  py: "Python",
  rs: "Rust",
  go: "Go",
  java: "Java",
  cpp: "C++",
  cs: "C#",
  rb: "Ruby",
  kt: "Kotlin",
  sql: "SQL",
  php: "PHP",
  c: "C",
  vue: "Vue",
  svelte: "Svelte",
  swift: "Swift",
  sh: "Shell",
  html: "HTML",
};
interface Location {
  path: string;
  lines: string[];
  index: number;
  token: string;
}
interface Candidate extends Location {
  topic: Topic;
}

function findLocations(snapshot: Snapshot) {
  const matches: Candidate[] = [],
    readable: Location[] = [];
  for (const { path, code } of snapshot.files) {
    if (/\.(?:json|toml|txt|mod|xml|ya?ml)$|(?:^|\/)(?:Dockerfile|Gemfile)$/i.test(path)) continue;
    const lines = code.split("\n");
    let inComment = false;
    lines.forEach((raw, index) => {
      const line = raw.trim();
      if (inComment || line.startsWith("/*")) {
        inComment = !line.includes("*/");
        return;
      }
      if (/^(?:\/\/|--|#|\*|<!--)/.test(line)) return;
      const token = line
        .match(/[a-zA-Z_$][\w.$]*/g)
        ?.find((word) => !/^(?:const|var|let|public|export|default|async|function|def)$/.test(word));
      if (!token) return;
      const source = { path, lines, index, token };
      readable.push(source);
      for (const topic of topics) {
        // Include up to the next four lines for a split SELECT ... FROM.
        const input =
          topic.area === "Database" && /\bselect\b/i.test(line)
            ? lines
                .slice(index, index + 5)
                .join(" ")
                .split(";", 1)[0]
            : line;
        const hit = topic.match!.exec(input);
        if (hit) matches.push({ ...source, token: hit[1] || hit[2], topic });
      }
    });
  }
  return { matches, readable };
}

function choose(snapshot: Snapshot, count: QuestionCount): Candidate[] {
  const { matches, readable } = findLocations(snapshot);
  if (!readable.length)
    throw new AppError(
      422,
      "Local practice needs readable application code. Choose another repository or try the sample.",
      "LOCAL_SOURCE",
    );
  const selected: Candidate[] = [];
  const paths = new Set<string>(),
    used = new Set<string>(),
    areas = new Map<string, number>();
  function pick(candidates: Candidate[]) {
    // Prefer a new construct and a different file over neighboring lines.
    let best: Candidate | undefined;
    let high = -1;
    for (const c of candidates) {
      const seen = areas.get(c.topic.area) ?? 0;
      const sameLine = used.has(c.path + ":" + c.index);
      if (
        seen >= 2 ||
        (seen && (sameLine || selected.some((s) => s.topic === c.topic && s.path === c.path)))
      )
        continue;
      const rank = (seen ? 0 : 4) + (paths.has(c.path) ? 0 : 2) + (sameLine ? 0 : 1);
      if (rank > high) {
        high = rank;
        best = c;
      }
    }
    if (!best) return false;
    selected.push(best);
    paths.add(best.path);
    areas.set(best.topic.area, (areas.get(best.topic.area) ?? 0) + 1);
    used.add(best.path + ":" + best.index);
    return true;
  }
  while (selected.length < count && pick(matches)) {
    /* prefer concrete syntax */
  }
  for (const topic of reviews) {
    if (selected.length === count) break;
    pick(readable.map((source) => ({ ...source, topic })));
  }
  return selected;
}

function excerpt({ lines, index }: Location) {
  let start = Math.max(0, index - 3),
    end = Math.min(lines.length, index + 5);
  while (lines.slice(start, end).join("\n").length > 2400 && end - start > 1) {
    if (index - start > end - index - 1) start++;
    else end--;
  }
  while (start < index && !lines[start].trim()) start++;
  while (end > index + 1 && !lines[end - 1].trim()) end--;
  return { startLine: start + 1, codeSnippet: lines.slice(start, end).join("\n") };
}

function followUp(level: number, index: number) {
  return level ? extensions[3 * (level - 1) + (index % 3)] : undefined;
}

export function localAnalysis(
  snapshot: Snapshot,
  difficulty: Difficulty,
  count: QuestionCount,
): Analysis {
  const selected = choose(snapshot, count);
  const level = difficulties.indexOf(difficulty);
  const stack = new Set<string>(),
    folders = new Set<string>();
  for (const { path, code } of snapshot.files) {
    const ext = path
      .split(".")
      .pop()!
      .toLowerCase()
      .replace(/^[cm]([tj]s)$/, "$1");
    if (languages[ext]) stack.add(languages[ext]);
    if (/["']react["']/.test(code)) stack.add("React");
    if (/["']next(?:\/|["'])/.test(code)) stack.add("Next.js");
    folders.add(path.includes("/") ? path.split("/").slice(0, -1).join("/") : "repository root");
  }
  const paths = [...folders].slice(0, 5).join(", ");
  return {
    projectSummary: {
      purpose:
        "Local practice uses patterns in the sampled source and approximate keyword grading. The project’s purpose is unverified.",
      techStack: stack.size ? [...stack].slice(0, 16) : ["Source files"],
      architecture:
        "Sampled locations include " +
        paths +
        ". Visible topics include " +
        [...new Set(selected.map((c) => c.topic.area.toLowerCase()))].slice(0, 5).join(", ") +
        ".",
    },
    questions: selected.map((source, i) => {
      const { path, index, topic, lines } = source;
      const symbol = lines[index].match(
        /\b(?:if|elif|while|for|return|throw|raise|except|catch)\b[(!\s]*(?:const\s+|let\s+|not\s+|new\s+)?([\w$.]+)/,
      )?.[1];
      const context =
        symbol && symbol !== source.token && /^\w+$/.test(source.token)
          ? " (" + symbol.slice(0, 50) + ")"
          : "";
      const extra = followUp(level, i);
      const fill = (template: string) => template.replace("@", () => source.token.slice(0, 65));
      const expectedKeyPoints = topic.points.map(([text]) => fill(text));
      if (extra) expectedKeyPoints.push(extra[1][0]);
      return {
        id: "local-" + level + "-" + (i + 1),
        focusArea: topic.area,
        targetFile: path,
        ...excerpt(source),
        questionText:
          path + ":" + (index + 1) + context + " — " + fill(topic.ask) + (extra ? " " + extra[0] : ""),
        expectedKeyPoints,
      };
    }),
  };
}

function topicFor(question: Question) {
  const topic = [...topics, ...reviews].find((t) => t.area === question.focusArea);
  if (!topic)
    throw new AppError(
      422,
      "This local session is outdated. Start a new practice session.",
      "LOCAL_TOPIC",
    );
  return topic;
}

export function localHint(question: Question): string {
  return topicFor(question).hint;
}

export function localEvaluation(questions: GradedQuestion[], answers: Answer[]): Evaluation {
  const byId = new Map(answers.map((a) => [a.questionId, a.text]));
  return {
    feedback: questions.map((q) => {
      const [, level, number] = q.id.split("-");
      const extra = followUp(Number(level), Number(number) - 1);
      const criteria = [...topicFor(q).points];
      if (extra) criteria.push(extra[1]);
      const text = (byId.get(q.id) ?? "")
        .replaceAll(q.questionText, "")
        .replaceAll(q.codeSnippet, "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
      const strengths: string[] = [],
        missed: string[] = [];
      criteria.forEach(([, ...patterns], i) => {
        const earns = text && patterns.every((pattern) => pattern.test(text));
        (earns ? strengths : missed).push(q.expectedKeyPoints[i]);
      });
      return {
        questionId: q.id,
        strengths,
        missed,
        score: Math.round((100 * strengths.length) / criteria.length),
        idealAnswer: q.expectedKeyPoints.join(" "),
      };
    }),
  };
}
