"use client";

import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  Copy,
  FileCode2,
  FolderGit2,
  Layers3,
  LoaderCircle,
  Mic,
  RefreshCw,
  Square,
  WrapText,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Highlight, Prism, type PrismTheme } from "prism-react-renderer";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Assistant } from "@/components/assistant";
import type { Answer, ErrorResponse, EvaluateRequest, ProjectSummary, Question, Session } from "@/types";
import styles from "./room.module.css";

const maxAnswerLength = 8_000;
const codeTheme: PrismTheme = {
  plain: { color: "#27354a", backgroundColor: "#f8fafc" },
  styles: [
    {
      types: ["comment", "prolog", "doctype", "cdata"],
      style: { color: "#5b6879", fontStyle: "italic" },
    },
    { types: ["punctuation", "operator"], style: { color: "#41536d" } },
    { types: ["string", "char", "attr-value", "inserted", "regex"], style: { color: "#00674c" } },
    { types: ["keyword", "tag", "atrule", "selector"], style: { color: "#7c34a6" } },
    {
      types: ["function", "function-variable", "attr-name", "class-name", "builtin"],
      style: { color: "#164eb6" },
    },
    {
      types: ["number", "boolean", "variable", "constant", "property", "deleted"],
      style: { color: "#9d4022" },
    },
  ],
};
const languages: Record<string, string> = {
  mjs: "js",
  cjs: "js",
  mts: "ts",
  cts: "ts",
  rs: "rust",
  cc: "cpp",
  hpp: "cpp",
  h: "c",
  gql: "graphql",
  vue: "markup",
  svelte: "markup",
  astro: "markup",
  cxx: "cpp",
};

interface Snapshot {
  session: Session;
  deadline: number;
}

async function apiError(response: Response) {
  const body: ErrorResponse | null = await response.json().catch(() => null);
  return new Error(body?.error || "The server couldn't process this request. Please retry.");
}

function errorMessage(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "Connection interrupted. Check your connection and try again.";
}

async function updateSession(
  id: string,
  body: { start: true } | Answer,
  signal?: AbortSignal,
): Promise<Snapshot> {
  const url = "/api/sessions/" + encodeURIComponent(id);
  let response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  // Another tab may have answered, or the previous acknowledgement may have been lost.
  if (response.status === 409 && "questionId" in body) {
    response = await fetch(url, { cache: "no-store", signal });
  }
  if (!response.ok) throw await apiError(response);
  const session: Session = await response.json();
  if ("questionId" in body && !session.answers.some((answer) => answer.questionId === body.questionId)) {
    throw new Error("This answer hasn't been saved yet. Please try again.");
  }
  // Use server time for clients with skewed clocks. HTTP Date only has second precision.
  const skew = Date.parse(response.headers.get("date") ?? "") - Date.now();
  const start = Date.parse(session.questionStartedAt || session.createdAt);
  const deadline = start + session.secondsPerQuestion * 1000 - (Math.abs(skew) > 2000 ? skew : 0);
  return { session, deadline };
}

function RoomStatus({ title, error, retry }: { title: string; error: string; retry: () => void }) {
  return (
    <main className={styles.status}>
      {error ? <CircleAlert size={30} /> : <LoaderCircle className="animate-spin" size={30} />}
      <h1 aria-live="polite">{title}</h1>
      {error && (
        <>
          <p role="alert">{error}</p>
          <div className="flex items-center gap-5">
            <Link href="/new">Back to setup</Link>
            <button className={styles.primary} onClick={retry}>
              <RefreshCw size={16} /> Try again
            </button>
          </div>
        </>
      )}
    </main>
  );
}

export default function VivaRoom() {
  const { sessionId } = useParams<{ sessionId: string }>();
  return <Interview key={sessionId} id={sessionId} />;
}

function Interview({ id }: { id: string }) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const session = snapshot?.session;
  const question = session?.questions[session.answers.length];

  useEffect(() => {
    if (question) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function open() {
      if (!session) {
        const data = await updateSession(id, { start: true }, signal);
        if (!signal.aborted) setSnapshot(data);
        return;
      }
      if (!session.report) {
        const request: EvaluateRequest = { sessionId: id };
        const response = await fetch("/api/evaluate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
          signal,
        });
        if (!response.ok) throw await apiError(response);
      }
      if (!signal.aborted) router.replace("/report/" + encodeURIComponent(id));
    }

    void open().catch((e) => {
      if (!signal.aborted) setError(errorMessage(e));
    });
    return () => controller.abort();
  }, [attempt, id, question, router, session]);

  useEffect(() => {
    if (!question) return;
    window.dispatchEvent(new CustomEvent("viva-question", { detail: question.id }));
  }, [question]);

  if (!snapshot || !question) {
    const busy = session?.report
      ? "Opening your report"
      : session
        ? "Reviewing your answers"
        : "Opening your viva";
    const failed = session ? "Your answers are saved" : "Couldn’t open this viva";
    return (
      <RoomStatus
        title={error ? failed : busy}
        error={error}
        retry={() => {
          setError("");
          setAttempt((value) => value + 1);
        }}
      />
    );
  }

  return <Round key={question.id} {...snapshot} question={question} advance={setSnapshot} />;
}

const Evidence = memo(function Evidence({
  question,
  summary,
}: {
  question: Question;
  summary: ProjectSummary;
}) {
  const [wrap, setWrap] = useState(true);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const extension = question.targetFile.split(".").pop()?.toLowerCase() || "text";
  const language =
    languages[extension] || (Object.hasOwn(Prism.languages, extension) ? extension : "clike");

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(question.codeSnippet);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <section className={styles.evidence} aria-label="Code excerpt">
      <div className={styles.fileBar}>
        <FileCode2 size={18} className="shrink-0" />
        <span title={question.targetFile}>{question.targetFile}</span>
        <button
          type="button"
          aria-pressed={wrap}
          aria-label="Wrap lines"
          title="Wrap lines"
          onClick={() => setWrap((value) => !value)}
        >
          <WrapText size={17} />
        </button>
        <button type="button" onClick={copy} title="Copy code" aria-label="Copy code">
          {copied === "done" ? <Check size={17} /> : <Copy size={16} />}
        </button>
        {copied && (
          <small role="status">
            {copied === "done" ? "Copied" : "Select the code to copy it manually"}
          </small>
        )}
      </div>
      <Highlight theme={codeTheme} code={question.codeSnippet.trimEnd()} language={language}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre className={styles.code} tabIndex={0} data-wrap={wrap} aria-label={question.targetFile}>
            <code>
              {tokens.map((line, index) => (
                <span key={index} {...getLineProps({ line })}>
                  <span className={styles.line} aria-hidden>
                    {question.startLine + index}
                  </span>
                  <span>
                    {line.map((token, i) => (
                      <span key={i} {...getTokenProps({ token })} />
                    ))}
                  </span>
                </span>
              ))}
            </code>
          </pre>
        )}
      </Highlight>
      <details className={styles.architecture}>
        <summary>
          <Layers3 size={18} /> Project architecture <ChevronDown size={17} />
        </summary>
        <div>
          <p>{summary.purpose}</p>
          <ul>
            {summary.techStack.map((tech, i) => (
              <li key={i}>{tech}</li>
            ))}
          </ul>
          <p>{summary.architecture}</p>
        </div>
      </details>
    </section>
  );
});

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: (event: { results: SpeechRecognitionResultList }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  abort(): void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

function useDictation(onText: (next: string) => void) {
  const active = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState("");

  const stop = useCallback(() => {
    const recognition = active.current;
    active.current = null;
    recognition?.abort();
    setListening(false);
  }, []);
  useEffect(
    () => () => {
      const recognition = active.current;
      active.current = null;
      recognition?.abort();
    },
    [],
  );

  function toggle(draft: string) {
    if (active.current) return stop();
    const browser = window as SpeechWindow;
    const Speech = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Speech) {
      setMicError("Dictation is unavailable in this browser. Type your answer or try Chrome.");
      return;
    }
    setMicError("");
    try {
      const recognition = new Speech();
      recognition.lang = navigator.language || "en-US";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = ({ results }) => {
        if (active.current !== recognition) return;
        const transcript = Array.from(results, (result) => result[0].transcript.trim()).join(" ");
        const next = [draft.trimEnd(), transcript].filter(Boolean).join(" ");
        onText(next.slice(0, maxAnswerLength));
        if (next.length >= maxAnswerLength) stop();
      };
      recognition.onerror = ({ error }) => {
        if (active.current !== recognition) return;
        setMicError(
          error === "not-allowed" || error === "service-not-allowed"
            ? "Allow microphone access in your browser to dictate an answer."
            : "Dictation stopped. Check your microphone or connection, then try again.",
        );
        stop();
      };
      recognition.onend = () => {
        if (active.current !== recognition) return;
        active.current = null;
        setListening(false);
      };
      active.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      stop();
      setMicError("Couldn't start dictation. You can still type your answer.");
    }
  }
  return { listening, micError, toggle, stop };
}

function Countdown({ seconds }: { seconds: number }) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <span
      className={styles.clock}
      data-urgent={seconds <= 15}
      role="timer"
      aria-label={seconds + " seconds remaining"}
      title="Your draft submits automatically at 00:00"
    >
      <Clock3 size={17} /> {pad(Math.floor(seconds / 60))}:{pad(seconds % 60)}
    </span>
  );
}

function Round({
  session,
  deadline,
  question,
  advance,
}: Snapshot & {
  question: Question;
  advance: (value: Snapshot) => void;
}) {
  const draftKey = `codeviva:${session.id}:${question.id}`;
  const [text, setText] = useState(() => {
    try {
      return sessionStorage.getItem(draftKey) || "";
    } catch {
      return "";
    }
  });
  const latest = useRef(text);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const pending = useRef(false);
  const timedSubmission = useRef(false);
  const room = useRef<HTMLElement>(null);
  const prompt = useRef<HTMLHeadingElement>(null);
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
  const expired = seconds === 0;
  const index = session.answers.length;

  useEffect(() => {
    if (room.current?.parentElement) room.current.parentElement.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: "instant" });
    if (document.activeElement === document.body) prompt.current?.focus({ preventScroll: true });
  }, []);

  function edit(next: string) {
    if (pending.current || Date.now() >= deadline) return;
    latest.current = next;
    setText(next);
    setConfirmSkip(false);
    try {
      sessionStorage.setItem(draftKey, next);
    } catch {
      /* Keep the in-memory draft. */
    }
  }

  const { stop, toggle, listening, micError } = useDictation(edit);
  const submit = useCallback(
    async (skip: boolean) => {
      if (pending.current) return;
      pending.current = true;
      const timedOut = Date.now() >= deadline;
      timedSubmission.current = timedOut;
      stop();
      setSaving(true);
      setError("");
      setConfirmSkip(false);
      try {
        const updated = await updateSession(session.id, {
          questionId: question.id,
          text: skip && !timedOut ? "" : latest.current.trim(),
          timedOut,
        });
        try {
          sessionStorage.removeItem(draftKey);
        } catch {
          /* Storage disabled. */
        }
        advance(updated);
      } catch (e) {
        pending.current = false;
        setError(errorMessage(e));
        setSaving(false);
      }
    },
    [advance, deadline, draftKey, question.id, session.id, stop],
  );

  useEffect(() => {
    function tick() {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0 && !timedSubmission.current) void submit(false);
    }
    tick();
    const timer = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline, submit]);

  return (
    <main className={styles.room} ref={room}>
      <div className={styles.context}>
        <div className={styles.repo}>
          <FolderGit2 size={21} />
          <strong title={session.repo}>{session.repo}</strong>
          <span>{session.difficulty}</span>
        </div>
        <div className={styles.progress}>
          <span>
            Question <b>{index + 1}</b> of {session.questionCount}
          </span>
          <div className={styles.track} aria-hidden>
            {session.questions.map((q, i) => (
              <i key={q.id} data-active={i <= index} />
            ))}
          </div>
          <Countdown seconds={seconds} />
          <span role="status" className="sr-only">
            {expired
              ? "Time is up. Saving your draft."
              : seconds <= 15
                ? "15 seconds or less remaining."
                : ""}
          </span>
          <Assistant />
        </div>
      </div>
      <div className={styles.workspace}>
        <Evidence question={question} summary={session.projectSummary} />
        <div className={styles.interview}>
          <div className={styles.prompt}>
            <span className={styles.focus}>{question.focusArea}</span>
            <h1 ref={prompt} tabIndex={-1}>
              {question.questionText}
            </h1>
          </div>
          <div className={styles.response}>
            <label htmlFor="answer">Your answer</label>
            <div className={styles.editor}>
              <textarea
                id="answer"
                rows={5}
                placeholder="Explain your reasoning in your own words…"
                value={text}
                maxLength={maxAnswerLength}
                readOnly={listening || saving || expired}
                onChange={(event) => edit(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && text.trim()) {
                    event.preventDefault();
                    void submit(false);
                  }
                }}
              />
              <div className={styles.tools}>
                <button
                  type="button"
                  onClick={() => toggle(text)}
                  aria-pressed={listening}
                  disabled={saving || expired || text.length >= maxAnswerLength}
                >
                  {listening ? (
                    <>
                      <Square size={12} fill="currentColor" /> Stop dictation
                    </>
                  ) : (
                    <>
                      <Mic size={16} /> Dictate
                    </>
                  )}
                </button>
                <span>{text.length} / 8000</span>
              </div>
            </div>
            {(error || micError) && (
              <p className={styles.error} role="alert">
                {error || micError}
              </p>
            )}
            <div className={styles.actions}>
              {confirmSkip && !expired ? (
                <>
                  <button className={styles.secondary} onClick={() => setConfirmSkip(false)}>
                    Keep writing
                  </button>
                  <button className={styles.primary} onClick={() => void submit(true)}>
                    Discard &amp; skip
                  </button>
                </>
              ) : (
                <>
                  <button
                    className={styles.secondary}
                    onClick={() => {
                      stop();
                      if (text.trim()) setConfirmSkip(true);
                      else void submit(true);
                    }}
                    disabled={saving || expired}
                  >
                    Skip question
                  </button>
                  <button
                    className={styles.primary}
                    disabled={saving || (!expired && !text.trim())}
                    onClick={() => void submit(false)}
                    title="Submit with Ctrl + Enter or ⌘ + Enter"
                  >
                    {saving ? (
                      <>
                        <LoaderCircle size={16} className="animate-spin" />{" "}
                        {expired ? "Time’s up" : "Saving"}
                      </>
                    ) : (
                      <>
                        {expired
                          ? "Retry save"
                          : index + 1 === session.questionCount
                            ? "Finish viva"
                            : "Submit answer"}{" "}
                        <ArrowRight size={17} />
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
