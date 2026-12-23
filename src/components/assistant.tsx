"use client";
import { createContext, useContext, useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import { ArrowUp, Lightbulb, X, LoaderCircle, RotateCcw } from "lucide-react";
import type { AssistantMessage, AssistantRequest, AssistantResponse } from "@/types";
import { api, errorMessage } from "@/lib/client";
import s from "./assistant.module.css";

function VivaMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 5H10C5.7 5 3 8 3 12.5V16c0 3 1.4 5 4 6v3.3l5.4-3.2H18c4.5 0 7-2.5 7-6.3v-2.6" />
      <path d="M10.5 12v3M17.5 12v3" strokeWidth="2.5" />
      <path
        d="m22.3 1 .9 3.1 3.4 1.3-3.4 1.1-1 3.2-1.1-3.2-3.2-1.1L21 4.1z"
        fill="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}
const Enabled = createContext(false);
export const useAiEnabled = () => useContext(Enabled);
export function AssistantProvider({
  aiEnabled,
  children,
}: {
  aiEnabled: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  return (
    <Enabled.Provider value={aiEnabled}>
      {children}
      {!path.startsWith("/viva/") && !["/signup", "/login", "/demo"].includes(path) && (
        <Assistant key={path} />
      )}
    </Enabled.Provider>
  );
}
export function Assistant() {
  const path = usePathname();
  const aiEnabled = useAiEnabled();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const latest = useRef<string | undefined>(undefined);
  const scope = path.match(/^\/(viva|report)\/([^/]+)/);
  const room = scope?.[1] === "viva";
  const report = scope?.[1] === "report";
  const suggestions = room
    ? ["Give me a hint", "Explain the architecture", "How does timing work?"]
    : report
      ? ["What should I review?", "Explain my score"]
      : [
          "Which difficulty should I pick?",
          "How do I use a sample repo?",
          "How is my score calculated?",
        ];

  useEffect(() => {
    function focusQuestion(e: Event) {
      latest.current = (e as CustomEvent<string>).detail;
    }
    window.addEventListener("viva-question", focusQuestion);
    function ask() {
      setOpen(true);
    }
    window.addEventListener("ask-viva", ask);
    return () => {
      window.removeEventListener("viva-question", focusQuestion);
      window.removeEventListener("ask-viva", ask);
    };
  }, []);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [open, messages, busy, error]);
  function close() {
    setOpen(false);
    setTimeout(() => trigger.current?.focus(), 0);
  }
  async function send(prompt: string) {
    if (busy || !prompt.trim()) return;
    const thread: AssistantMessage[] = [...messages, { role: "user", text: prompt.trim() }];
    const body: AssistantRequest = {
      messages: thread.slice(-9),
      sessionId: scope?.[2],
      questionId: latest.current,
    };
    setMessages(thread);
    setBusy(true);
    setInput("");
    setError("");
    try {
      const result = await api<AssistantResponse>("/api/assistant", body);
      setMessages([...thread, { role: "assistant", text: result.text }]);
    } catch (e) {
      setError(errorMessage(e));
      setMessages(thread.slice(0, -1));
      setInput(prompt);
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  }
  return (
    <div
      className={room ? s.inline : s.wrapper}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      {(room || (report && !open)) && (
        <button
          type="button"
          ref={trigger}
          className={s.trigger}
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label="Ask Viva"
          aria-haspopup="dialog"
        >
          <VivaMark size={room ? 20 : 23} />
          <span>Ask Viva</span>
        </button>
      )}
      {open && (
        <section className={s.panel + " pop-in"} role="dialog" aria-label="Ask Viva">
          <div className={s.top}>
            <div className={s.mark}>
              <VivaMark size={25} />
            </div>
            <div className="grow">
              <h2>Viva</h2>
              <span>{aiEnabled ? "AI assistant" : "Practice guide · Offline"}</span>
            </div>
            {messages.length > 0 && (
              <button
                disabled={busy}
                onClick={() => {
                  setMessages([]);
                  setError("");
                }}
                aria-label="Clear chat"
                title="Clear chat"
              >
                <RotateCcw size={16} />
              </button>
            )}
            <button aria-label="Close assistant" onClick={close}>
              <X size={20} />
            </button>
          </div>
          <div className={s.history} ref={history} aria-live="polite">
            <div className={s.reply}>
              {room
                ? "Want a nudge? I can give you a hint or explain the project. Your timer is still running."
                : report
                  ? "Let’s review your results. Open a question and ask me about it."
                  : "Hey, I’m Viva. I can help you set up an interview, choose a level, or understand your score."}
            </div>
            {messages.map(({ role, text }, i) => (
              <div key={i} className={role === "user" ? s.mine : s.reply}>
                {text}
              </div>
            ))}
            {busy ? (
              <LoaderCircle size={17} aria-label="Thinking" className="text-lime animate-spin" />
            ) : (
              !messages.length && (
                <div className={s.prompts}>
                  {suggestions.map((text) => (
                    <button key={text} onClick={() => send(text)}>
                      <Lightbulb size={14} />
                      {text}
                    </button>
                  ))}
                </div>
              )
            )}
            {error && (
              <p role="alert" className="ui-error">
                {error}
              </p>
            )}
          </div>
          <form
            className={s.composer}
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <textarea
              rows={2}
              ref={field}
              value={input}
              maxLength={1500}
              aria-label="Ask Viva a question"
              placeholder="Ask Viva a question…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
            />
            <button aria-label="Send message" disabled={!input.trim() || busy}>
              <ArrowUp size={19} />
            </button>
          </form>
          <small>
            {aiEnabled
              ? "Viva can make mistakes. Check important details."
              : "Add a Gemini key for open-ended AI tutoring."}
          </small>
        </section>
      )}
    </div>
  );
}
