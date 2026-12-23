"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  Play,
  ChevronDown,
  CirclePlay,
  FileCheck2,
  Lightbulb,
  LoaderCircle,
  MessagesSquare,
  Plus,
  Sparkles,
  Target,
  Trophy,
  FolderGit2,
} from "lucide-react";
import { askViva, Avatar, Breadcrumb, useWorkspace } from "@/components/workspace";
import { SessionRows } from "@/components/sessions";
import type { Session, SessionSummary } from "@/types";
import { api, errorMessage } from "@/lib/client";
import s from "./dashboard.module.css";

type Finished = SessionSummary & { score: number };
function fmt(date: string) {
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function ProgressChart({ reports }: { reports: Finished[] }) {
  const [days, setDays] = useState("30");
  const [hover, setHover] = useState<number | null>(null);
  const data = reports
    .filter((x) => days === "all" || Date.parse(x.createdAt) > Date.now() - Number(days) * 86400000)
    .reverse();
  const coords = data.map((x, i) => ({
    x: data.length === 1 ? 50 : (i * 100) / (data.length - 1),
    y: 100 - x.score,
  }));
  const line = coords
    .map((pt, i) => {
      if (i === 0) return "M" + pt.x + " " + pt.y;
      const prev = coords[i - 1],
        w = (pt.x - prev.x) * 0.38;
      return (
        " C" + (prev.x + w) + " " + prev.y + " " + (pt.x - w) + " " + pt.y + " " + pt.x + " " + pt.y
      );
    })
    .join("");
  const step = Math.max(1, Math.ceil(data.length / 7));
  const delta = data.length > 1 ? data[data.length - 1].score - data[0].score : 0;
  return (
    <section className={s.chart + " panel"}>
      <div className={s.panelHead}>
        <h2>Readiness trend</h2>
        <div className={s.filter}>
          <select
            aria-label="Chart date range"
            value={days}
            onChange={(e) => {
              setHover(null);
              setDays(e.target.value);
            }}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="all">All sessions</option>
          </select>
          <ChevronDown size={14} />
        </div>
      </div>
      {data.length > 0 ? (
        <>
          <div className={s.trendNote}>
            {delta !== 0 && (
              <span data-down={delta < 0}>
                {delta > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                {Math.abs(delta)} pts
              </span>
            )}
            {data.length > 1 ? "Across " + data.length + " completed vivas" : "One completed viva"}
          </div>
          <div className={s.graph} onMouseLeave={() => setHover(null)}>
            {[0, 25, 50, 75, 100].map((value) => (
              <div className={s.gridLine} style={{ bottom: value + "%" }} key={value}>
                <span>{value}</span>
              </div>
            ))}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="blue-shade" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#558aec" stopOpacity=".26" />
                  <stop offset="100%" stopColor="#558aec" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {coords.length > 1 && <path d={line + " L100 100 L0 100Z"} fill="url(#blue-shade)" />}
              <path
                d={line}
                fill="none"
                stroke="#386ed6"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {coords.map((point, i) => (
              <div key={data[i].id}>
                <Link
                  href={"/report/" + data[i].id}
                  aria-label={fmt(data[i].createdAt) + ", " + data[i].score + " percent. View report"}
                  className={s.point}
                  data-latest={i === data.length - 1}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onMouseEnter={() => setHover(i)}
                  style={{ left: point.x + "%", top: point.y + "%" }}
                >
                  {(hover === i || (hover === null && i === data.length - 1)) && (
                    <b data-right={point.x > 85} data-low={point.y < 10}>
                      {hover === i ? fmt(data[i].createdAt) + " · " : ""}
                      {data[i].score}%
                    </b>
                  )}
                </Link>
                {(i === data.length - 1 || (i % step === 0 && i + step <= data.length - 1)) && (
                  <small style={{ left: point.x + "%" }}>{fmt(data[i].createdAt)}</small>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className={s.empty}>No completed interviews in this period.</div>
      )}
    </section>
  );
}

function Latest({ session }: { session: Session }) {
  const report = session.report!;
  const best = [...report.categories].sort((a, b) => b.score - a.score);
  const weak = best.at(-1)!;
  return (
    <section className={s.areas + " panel"}>
      <div className={s.panelHead}>
        <h2>Skill breakdown</h2>
        <Link aria-label="View latest report" className={s.iconLink} href={"/report/" + session.id}>
          <ArrowUpRight size={18} />
        </Link>
      </div>
      <p>Latest viva · {fmt(session.createdAt)}</p>
      <div className={s.bars}>
        {(best.length > 4 ? [...best.slice(0, 3), weak] : best).map((item) => (
          <div key={item.category}>
            <div className={s.category}>
              <span>{item.category}</span>
              <b>{item.score}%</b>
            </div>
            <div className={s.track}>
              <i
                style={{
                  width: item.score + "%",
                  background: item.score < 65 ? "#e5a740" : item.score < 90 ? "#5584df" : "#28ad82",
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Insights({ session }: { session: Session }) {
  const sorted = [...session.report!.categories].sort((a, b) => a.score - b.score);
  const low = sorted[0],
    high = sorted.at(-1)!;
  const feedback = session.report!.feedback.find(
    (item) =>
      item.missed.length &&
      session.questions.find((q) => q.id === item.questionId)?.focusArea === low.category,
  );
  return (
    <section className={s.insights + " panel"}>
      <h2>
        <Sparkles size={18} />
        Study insights
      </h2>
      <Link href={"/report/" + session.id} className={s.focus}>
        <b>
          <Lightbulb size={16} /> {low.score === 100 ? "Keep practicing" : "Focus on " + low.category}
        </b>
        <p>{feedback?.missed[0] || "Talk through an edge case from your last session."}</p>
        <span>
          Review answers <ArrowRight size={13} />
        </span>
      </Link>
      <div className={s.strong}>
        <b>
          <Trophy size={15} /> {high.score > 0 ? high.category : "Next step"}
        </b>
        <p>
          {high.score > 0
            ? "Your strongest topic in the last viva, with a score of " + high.score + "%."
            : "Start with a short practice session and explain each step."}
        </p>
      </div>
    </section>
  );
}
export default function Dashboard() {
  const { account, sessions, loading } = useWorkspace();
  const reports = sessions.filter((item): item is Finished => item.score !== null);
  const [latest, setLatest] = useState<Session>();
  const [error, setError] = useState("");
  const newest = reports[0]?.id;
  const demo = account?.mode === "demo";
  useEffect(() => {
    let active = true;
    setError("");
    setLatest(undefined);
    if (newest)
      api<Session>("/api/sessions/" + newest)
        .then((x) => {
          if (active) setLatest(x);
        })
        .catch((e) => {
          if (active) setError(errorMessage(e));
        });
    return () => {
      active = false;
    };
  }, [newest]);
  if (loading)
    return (
      <div className="loading-view">
        <LoaderCircle className="animate-spin" size={18} />
        Opening dashboard…
      </div>
    );
  const average = reports.length
    ? Math.round(reports.reduce((total, x) => total + x.score, 0) / reports.length)
    : 0;
  const answered = reports.reduce((total, x) => total + x.answered, 0);
  const best = Math.max(0, ...reports.map((x) => x.score));
  const first = account?.name.split(/\s+/)[0];
  const stats = [
    {
      title: "Vivas completed",
      value: reports.length,
      icon: FileCheck2,
      tag:
        reports.length > 0
          ? "+" +
            reports.filter((x) => Date.parse(x.createdAt) > Date.now() - 7 * 86400000).length +
            " this week"
          : "",
    },
    { title: "Questions reviewed", value: answered, icon: MessagesSquare, tag: "" },
    {
      title: "Average readiness",
      value: reports.length ? average + "%" : "—",
      icon: Target,
      tag: reports.length ? "Best " + best + "%" : "",
    },
  ];
  return (
    <main className="content-page">
      <Breadcrumb title="Dashboard" />
      <header className={s.header}>
        <div className={s.identity}>
          <Link href="/profile" aria-label="See profile">
            <Avatar large account={account} />
          </Link>
          <div>
            <h1>
              {first
                ? "Welcome" + (sessions.length ? " back" : "") + ", " + first
                : "Welcome to CodeViva"}
            </h1>
            <p>{demo ? "Demo workspace" : account?.email || "Guest workspace"}</p>
          </div>
        </div>
        <div className={s.actions}>
          {!account ? (
            <Link className="ui-btn" href="/login">
              Sign in
            </Link>
          ) : (
            <button className="ui-btn" onClick={askViva}>
              <Sparkles size={16} /> Ask Viva
            </button>
          )}
          <Link href="/new" className="primary-btn">
            <Plus size={17} /> New viva
          </Link>
        </div>
      </header>
      {reports.length > 0 ? (
        <>
          <div className={s.stats}>
            {stats.map(({ title, value, icon: Icon, tag }) => (
              <section key={title} className={"panel " + s.stat}>
                <div className={s.statIcon}>
                  <Icon size={19} />
                </div>
                <div>
                  <p>{title}</p>
                  <strong>{value}</strong>
                </div>
                {tag && <small>{tag}</small>}
              </section>
            ))}
          </div>
          <div className={s.dashboard}>
            <ProgressChart reports={reports} />
            {latest?.report ? (
              <Latest session={latest} />
            ) : (
              <section className="panel p-6 subtle text-sm">{error || "Loading breakdown…"}</section>
            )}
            <section className={"panel " + s.recent}>
              <div className={s.panelHead}>
                <h2>Recent sessions</h2>
                <Link className="text-link" href="/history">
                  View all <ArrowRight size={14} />
                </Link>
              </div>
              <SessionRows sessions={sessions.slice(0, 4)} />
            </section>
            {latest?.report && <Insights session={latest} />}
          </div>
        </>
      ) : (
        <>
          <section className={s.first + " panel"}>
            <div>
              <h2>{sessions.length ? "Ready to continue?" : "Practice on your own code"}</h2>
              <p>
                {sessions.length
                  ? "Your interview is saved. Resume your session or start a new one."
                  : "Turn a public GitHub project into a timed interview. Get feedback on each answer and see which topics to review."}
              </p>
              <div className={s.actions}>
                {sessions.length ? (
                  <Link className="primary-btn" href={"/viva/" + sessions[0].id}>
                    Resume viva <ArrowRight size={16} />
                  </Link>
                ) : (
                  <Link className="primary-btn" href="/new">
                    <FolderGit2 size={16} />
                    Choose repository
                  </Link>
                )}
                <Link href="/demo" className="ui-btn">
                  <CirclePlay size={16} />
                  Explore demo
                </Link>
              </div>
            </div>
            <div className={s.painting} aria-hidden="true" />
          </section>
          {sessions.length > 0 ? (
            <section className={"panel " + s.recent}>
              <h2>Recent sessions</h2>
              <SessionRows sessions={sessions.slice(0, 4)} />
            </section>
          ) : (
            <div className={s.starters}>
              <Link href="/new?sample=1" className="panel">
                <Play size={21} />
                <h2>Try a sample viva</h2>
                <p>Answer questions about a TypeScript task manager.</p>
                <span>
                  Practice now <ArrowRight size={14} />
                </span>
              </Link>
              <button className="panel" onClick={askViva}>
                <Sparkles size={21} />
                <h2>Meet Viva</h2>
                <p>Get help choosing a level or ask for a hint during practice.</p>
                <span>
                  Ask Viva <ArrowRight size={14} />
                </span>
              </button>
              <Link href={account ? "/profile" : "/signup"} className="panel">
                <Target size={21} />
                <h2>{account ? "Your preferences" : "Save your results"}</h2>
                <p>
                  {account
                    ? "Choose a default difficulty and question count."
                    : "Create an account to track your progress over time."}
                </p>
                <span>
                  {account ? "My profile" : "Sign up"} <ArrowRight size={14} />
                </span>
              </Link>
            </div>
          )}
        </>
      )}
    </main>
  );
}
