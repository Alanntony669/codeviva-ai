"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Braces,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  CodeXml,
  GraduationCap,
  Layers3,
  LoaderCircle,
  ScanLine,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import { GitHub } from "@/components/marks";
import { Breadcrumb, useWorkspace } from "@/components/workspace";
import { useAiEnabled } from "@/components/assistant";
import { analyze, errorMessage } from "@/lib/client";
import { difficulties, type Difficulty, type QuestionCount } from "@/types";
import s from "./new.module.css";

const steps = ["Fetching tree", "Filtering files", "Mapping architecture", "Generating viva"];
const icons = [GraduationCap, CodeXml, Layers3];
const guidance = [
  "Core concepts and code flow",
  "Implementation and debugging",
  "System design and trade-offs",
];
const durations = [90, 120, 180];

function duration(seconds: number) {
  return [Math.floor(seconds / 60) + " min", seconds % 60 ? (seconds % 60) + " sec" : ""]
    .filter(Boolean)
    .join(" ");
}

export default function NewViva() {
  const { account, loading } = useWorkspace();
  const params = useSearchParams();
  const demo = params.has("sample");
  const repo = params.get("repo") || "";
  const initial = /^[a-z\d-]{1,39}\/[a-z\d._-]{1,100}$/i.test(repo) ? "https://github.com/" + repo : "";
  if (loading) return <div className="loading-view">Loading your settings…</div>;
  return <Setup key={String(account?.id) + demo + initial} demo={demo} initial={initial} />;
}
function Setup({ demo, initial }: { demo: boolean; initial: string }) {
  const { account } = useWorkspace();
  const aiEnabled = useAiEnabled();
  const [url, setUrl] = useState(initial);
  const [sample, setSample] = useState(demo);
  const [difficulty, setDifficulty] = useState<Difficulty>(account?.difficulty ?? "College Viva");
  const [count, setCount] = useState<QuestionCount>(account?.questionCount ?? 5);
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const dropdown = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const urlField = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const level = difficulties.indexOf(difficulty);
  const seconds = durations[level];
  const Icon = icons[level];
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!dropdown.current?.contains(e.target as Node)) setExpanded(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  function focusOption(i: number) {
    const items = dropdown.current?.querySelectorAll<HTMLButtonElement>("[role=option]");
    items?.[(i + 3) % 3]?.focus();
  }
  async function start(event: FormEvent) {
    event.preventDefault();
    if (step !== null) return;
    if (!sample && !url.trim()) {
      setError("Paste a public GitHub repository URL or try the sample repo.");
      urlField.current?.focus();
      return;
    }
    setExpanded(false);
    setStep(0);
    setError("");
    try {
      const id = await analyze(
        { repoUrl: url.trim(), difficulty, questionCount: count, sample },
        setStep,
      );
      setStep(4);
      router.push("/viva/" + id);
    } catch (e) {
      setStep(null);
      setError(errorMessage(e));
    }
  }
  function useSample() {
    setError("");
    setSample(!sample);
    setExpanded(false);
    if (sample) requestAnimationFrame(() => urlField.current?.focus());
  }
  return (
    <main className="content-page">
      <Breadcrumb title="New viva" />
      <div className={s.content}>
        <section className={s.hero}>
          <div className={s.intro}>
            <h1>Start a new viva</h1>
            <p>Practice answering technical questions about your own code.</p>
          </div>
        </section>
        <form onSubmit={start} className={s.form + " panel"} aria-label="Set up your viva">
          {step !== null ? (
            <div className={s.progress} role="status" aria-live="polite">
              <div className={s.scanner}>
                {step === 4 ? <Check size={26} /> : <ScanLine size={27} />}
              </div>
              <h2>
                {step === 4
                  ? "Your room is ready"
                  : sample
                    ? "Preparing the sample viva"
                    : "Analyzing repository"}
              </h2>
              <ul>
                {steps.map((item, id) => (
                  <li key={item} className={id <= step ? s.done : ""}>
                    {id < step ? (
                      <Check size={16} />
                    ) : step === id ? (
                      <LoaderCircle size={16} className="animate-spin" />
                    ) : (
                      <span />
                    )}
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <div className={s.repoHead}>
                <label htmlFor="github-url">GitHub repository</label>
                <button type="button" className={s.demo} onClick={useSample}>
                  {sample ? <X size={15} /> : <Sparkles size={15} />}
                  {sample ? "Use my repository" : "Try sample repo"}
                </button>
              </div>
              <div className={s.field + " " + (error ? s.invalid : "")}>
                <GitHub size={21} />
                <input
                  id="github-url"
                  name="repo"
                  ref={urlField}
                  autoComplete="off"
                  spellCheck="false"
                  autoCapitalize="none"
                  inputMode="url"
                  maxLength={300}
                  placeholder="https://github.com/username/repository"
                  value={sample ? "demo/taskflow" : url}
                  readOnly={sample}
                  aria-invalid={!!error}
                  aria-describedby={error ? "error" : "repository-help"}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setError("");
                  }}
                />
                {sample ? (
                  <span className={s.local}>Sample</span>
                ) : (
                  url && (
                    <button
                      type="button"
                      aria-label="Clear repository"
                      onClick={() => {
                        setUrl("");
                        setError("");
                        urlField.current?.focus();
                      }}
                    >
                      <X size={18} />
                    </button>
                  )
                )}
              </div>
              {error && (
                <div className={s.feedback + " ui-error"} id="error" role="alert">
                  <CircleAlert size={16} />
                  {error}
                </div>
              )}
              {!error && (
                <p id="repository-help" className={s.sampleCopy}>
                  {sample
                    ? "Taskflow is a TypeScript task manager with guided hints and local keyword scoring."
                    : !url.trim()
                      ? "Paste the main URL of a public repository, without a branch or file path."
                      : aiEnabled
                        ? "Selected public code and your answers will be sent to Gemini."
                        : "Local practice uses source patterns and approximate keyword scoring."}
                </p>
              )}
              {!sample && account?.mode === "demo" && (
                <p className={s.sampleCopy}>
                  You’re in the demo.{" "}
                  <a className="text-link" href="/login">
                    Sign in
                  </a>{" "}
                  before analyzing to keep the report in your account.
                </p>
              )}
              <div className={s.controls}>
                <div
                  ref={dropdown}
                  className={s.select}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setExpanded(false);
                      toggle.current?.focus();
                    }
                    if (e.key === "Tab") setExpanded(false);
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      const i = Number((document.activeElement as HTMLElement)?.dataset.option);
                      if (!expanded) setExpanded(true);
                      requestAnimationFrame(() =>
                        focusOption(Number.isNaN(i) ? level : i + (e.key === "ArrowDown" ? 1 : -1)),
                      );
                    }
                  }}
                >
                  <label id="difficulty-label" htmlFor="difficulty">
                    Difficulty level
                  </label>
                  <button
                    type="button"
                    id="difficulty"
                    ref={toggle}
                    aria-haspopup="listbox"
                    aria-controls={expanded ? "levels" : undefined}
                    aria-expanded={expanded}
                    onClick={() => {
                      setExpanded(!expanded);
                      if (!expanded) requestAnimationFrame(() => focusOption(level));
                    }}
                  >
                    <Icon size={19} />
                    <span>{difficulty}</span>
                    <ChevronDown size={17} />
                  </button>
                  {expanded && (
                    <div
                      className={s.menu + " pop-in"}
                      role="listbox"
                      id="levels"
                      aria-labelledby="difficulty-label"
                    >
                      {difficulties.map((item, i) => {
                        const Level = icons[i];
                        return (
                          <button
                            role="option"
                            tabIndex={-1}
                            key={item}
                            aria-selected={difficulty === item}
                            type="button"
                            data-option={i}
                            onClick={() => {
                              setDifficulty(item);
                              setExpanded(false);
                              toggle.current?.focus();
                            }}
                          >
                            <Level size={20} />
                            <div>
                              <div>{item}</div>
                              <small>
                                {guidance[i]} · {duration(durations[i])}
                              </small>
                            </div>
                            {level === i && <Check size={16} />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <fieldset>
                  <legend>Questions</legend>
                  <div className={s.count}>
                    {([5, 10] as const).map((n) => (
                      <label key={n} className={count === n ? s.chosen : ""}>
                        <input
                          type="radio"
                          name="count"
                          value={n}
                          checked={count === n}
                          onChange={() => setCount(n)}
                        />
                        {n}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
              <div className={s.footer}>
                <div className={s.duration} aria-live="polite">
                  <Clock3 size={18} />
                  <div>
                    <strong>{duration(seconds * count)} total</strong>
                    <span>{duration(seconds)} per question</span>
                  </div>
                </div>
                <button type="submit" className={s.go + " primary-btn"}>
                  {sample ? "Start sample viva" : "Analyze Repository"}{" "}
                  <ArrowRight size={20} strokeWidth={2.1} />
                </button>
              </div>
            </>
          )}
        </form>
        <ul className={s.details}>
          <li>
            <Braces />
            <div>
              <h2>Read the code</h2>
              <p>Each question points to a file and the exact lines to explain.</p>
            </div>
          </li>
          <li>
            <Timer />
            <div>
              <h2>Talk it through</h2>
              <p>Type or dictate an answer before the timer runs out.</p>
            </div>
          </li>
          <li>
            <ChartNoAxesColumn />
            <div>
              <h2>Review your score</h2>
              <p>Compare answers and download your study sheet.</p>
            </div>
          </li>
        </ul>
      </div>
    </main>
  );
}
