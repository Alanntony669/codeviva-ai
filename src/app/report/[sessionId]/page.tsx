"use client";

import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CircleDashed,
  Download,
  FileCode2,
  FolderGit2,
  Info,
  Lightbulb,
  LoaderCircle,
  Plus,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/client";
import { type CompletedSession, vivaMarkdown } from "@/lib/markdown";
import type { Answer, Feedback, Question, Session } from "@/types";
import styles from "./report.module.css";

export default function ReportPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  return <LoadReport key={sessionId} id={sessionId} />;
}

function LoadReport({ id }: { id: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api<Session>("/api/sessions/" + encodeURIComponent(id))
      .then((data) => {
        if (active) setSession(data);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [id, attempt]);

  if (session?.report) return <Readiness session={{ ...session, report: session.report }} />;
  if (error)
    return (
      <main className={styles.status}>
        <CircleAlert size={28} />
        <h1>Couldn’t open this report</h1>
        <p role="alert">{error}</p>
        <div className="flex gap-3">
          <Link className="ui-btn" href="/new">
            Back to setup
          </Link>
          <button
            className="primary-btn"
            onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}
          >
            <RefreshCw size={16} /> Try again
          </button>
        </div>
      </main>
    );
  if (session) {
    const done = session.answers.length === session.questionCount;
    return (
      <main className={styles.status}>
        <FolderGit2 size={28} />
        <h1>{done ? "Your answers are saved" : "Your viva is still in progress"}</h1>
        <p>
          {done
            ? "Return to the viva room to finish grading."
            : "Complete the remaining questions to see your readiness score."}
        </p>
        <Link className="primary-btn" href={"/viva/" + encodeURIComponent(id)}>
          {done ? "Finish evaluation" : "Resume viva"}
        </Link>
      </main>
    );
  }
  return (
    <main className={styles.status}>
      <LoaderCircle className="animate-spin" size={28} />
      <h1 aria-live="polite">Loading your report</h1>
    </main>
  );
}

function Overview({ session }: { session: CompletedSession }) {
  const { score, categories } = session.report;
  const answered = session.answers.filter((answer) => answer.text.trim()).length;
  const timedOut = session.answers.filter((answer) => answer.timedOut).length;
  return (
    <section className={styles.overview} aria-label="Readiness scores">
      <div className={styles.score}>
        <div
          className={styles.ring}
          role="meter"
          aria-label="Viva readiness"
          aria-valuenow={score}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={score + " out of 100"}
        >
          <svg viewBox="0 0 120 120" fill="none" strokeWidth="7" aria-hidden>
            <circle cx="60" cy="60" r="53" stroke="var(--border)" />
            {score > 0 && (
              <circle
                cx="60"
                cy="60"
                r="53"
                stroke="var(--accent)"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray={score + " 100"}
                transform="rotate(-90 60 60)"
              />
            )}
          </svg>
          <strong>
            {score}
            <span>out of 100</span>
          </strong>
        </div>
        <div className={styles.summary}>
          <h2>Viva readiness</h2>
          <p>
            {answered} of {session.questionCount} answered
          </p>
          <p>{timedOut} timed out</p>
        </div>
      </div>
      <div className={styles.breakdown}>
        <h2>Score by category</h2>
        <dl data-many={categories.length > 5}>
          {categories.map(({ category, score }) => (
            <div key={category}>
              <dt>{category}</dt>
              <dd>
                <span aria-hidden>
                  <i style={{ width: score + "%" }} />
                </span>
                {score}
                <span className="sr-only"> out of 100</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

interface Review {
  question: Question;
  answer: Answer;
  feedback: Feedback;
  index: number;
}

function FeedbackPanel({ review }: { review: Review }) {
  const { question, answer, feedback } = review;
  return (
    <div className={styles.detail}>
      <details className={styles.source}>
        <summary>
          <FileCode2 size={16} />
          <span>
            {question.targetFile} · Line {question.startLine}
          </span>
          <ChevronDown size={16} />
        </summary>
        <pre tabIndex={0} aria-label={question.targetFile}>
          <code>{question.codeSnippet}</code>
        </pre>
      </details>
      <div>
        <h4>Your answer {answer.timedOut && <em>Time expired</em>}</h4>
        <p className={styles.answer} tabIndex={answer.text.length > 350 ? 0 : undefined}>
          {answer.text || (answer.timedOut ? "No answer submitted." : "Skipped this question.")}
        </p>
      </div>
      <div className={styles.checklist}>
        <div>
          <h4>
            <CheckCircle2 size={16} /> What you got right
          </h4>
          {feedback.strengths.length ? (
            <ul>
              {feedback.strengths.map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          ) : (
            <p>No key points recorded.</p>
          )}
        </div>
        <div>
          <h4>
            <CircleDashed size={16} /> What you missed
          </h4>
          {feedback.missed.length ? (
            <ul>
              {feedback.missed.map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          ) : (
            <p>No gaps identified.</p>
          )}
        </div>
      </div>
      <div className={styles.ideal}>
        <h4>Ideal answer</h4>
        <p>{feedback.idealAnswer}</p>
      </div>
    </div>
  );
}

function Readiness({ session }: { session: CompletedSession }) {
  const [expanded, setExpanded] = useState<number | null>(0);
  const report = useRef<HTMLElement>(null);
  const [downloadError, setDownloadError] = useState("");
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const current = expanded === null ? null : session.questions[expanded].id;
  useEffect(() => {
    if (report.current?.parentElement) report.current.parentElement.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  useEffect(() => {
    if (current) window.dispatchEvent(new CustomEvent("viva-question", { detail: current }));
  }, [current]);

  // The evaluation endpoint normalizes both arrays to question order.
  const reviews: Review[] = session.questions.map((question, index) => ({
    question,
    index,
    answer: session.answers[index],
    feedback: session.report.feedback[index],
  }));
  const priorities = reviews
    .filter((row) => row.feedback.missed.length)
    .sort((a, b) => a.feedback.score - b.feedback.score)
    .slice(0, 3);

  function open(index: number, jump = false) {
    if (!jump && expanded === index) return setExpanded(null);
    setExpanded(index);
    requestAnimationFrame(() => {
      const button = buttons.current[index];
      if (!button) return;
      if (jump) button.focus({ preventScroll: true });
      const top = report.current?.parentElement?.getBoundingClientRect().top ?? 0;
      if (jump || button.getBoundingClientRect().top < Math.max(0, top)) {
        button.scrollIntoView({ block: "start" });
      }
    });
  }

  function download() {
    try {
      const data = new Blob([vivaMarkdown(session)], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "codeviva-" + session.repo.replace(/[^a-z0-9_-]+/gi, "-") + ".md";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadError("");
    } catch (e) {
      setDownloadError(errorMessage(e));
    }
  }

  return (
    <main className={styles.report} ref={report}>
      <div className={styles.heading}>
        <div>
          <h1>Readiness report</h1>
          <p>
            <FolderGit2 size={16} />
            {session.repo}
            <span>·</span>
            {session.difficulty}
          </p>
        </div>
        <div className={styles.actions}>
          <Link href="/new" className="ui-btn">
            <Plus size={17} /> New viva
          </Link>
          <button className="primary-btn" onClick={download} title="Download Markdown file">
            <Download size={17} /> Download Viva Cheat Sheet
          </button>
        </div>
      </div>
      {downloadError && (
        <p className="ui-error mb-4" role="alert">
          {downloadError}
        </p>
      )}
      <Overview session={session} />
      {(session.sample || session.local) && (
        <p className={styles.sample}>
          <Info size={15} /> {session.sample ? "Sample viva" : "Local practice"} · A local keyword
          checklist estimates your scores.
        </p>
      )}
      <section className={styles.notes}>
        <h2>
          <Lightbulb size={20} /> Study notes
        </h2>
        {priorities.length ? (
          <div className={styles.priorities}>
            {priorities.map(({ question, feedback, index }) => (
              <button
                key={question.id}
                onClick={() => open(index, true)}
                aria-controls={"review-" + index}
              >
                <span>
                  Q{index + 1} · {question.focusArea}
                  <ArrowUpRight size={17} />
                </span>
                {feedback.missed[0]}
              </button>
            ))}
          </div>
        ) : (
          <p>
            Cover the model answers and explain each snippet aloud. Then describe a change that would
            break your solution.
          </p>
        )}
      </section>
      <section className={styles.reviews}>
        <h2>Question review</h2>
        {reviews.map((review) => {
          const { question, index, feedback } = review;
          const active = expanded === index;
          return (
            <article key={question.id}>
              <h3>
                <button
                  id={"question-" + index}
                  ref={(element) => {
                    buttons.current[index] = element;
                  }}
                  aria-expanded={active}
                  aria-controls={"review-" + index}
                  onClick={() => open(index)}
                >
                  <span className={styles.question}>
                    <small>
                      Q{index + 1} · {question.focusArea}
                    </small>
                    {question.questionText}
                  </span>
                  <span className={styles.points}>
                    {feedback.score}
                    <span>/100</span>
                  </span>
                  <ChevronDown size={18} />
                </button>
              </h3>
              <div
                role="region"
                id={"review-" + index}
                aria-labelledby={"question-" + index}
                hidden={!active}
              >
                {active && <FeedbackPanel review={review} />}
              </div>
            </article>
          );
        })}
      </section>
    </main>
  );
}
