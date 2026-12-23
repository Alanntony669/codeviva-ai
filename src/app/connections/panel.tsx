"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Database,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { GitHub } from "@/components/marks";
import { Breadcrumb, useWorkspace } from "@/components/workspace";
import type { ConnectionResults } from "@/lib/server/connections";
import { api, errorMessage } from "@/lib/client";
import s from "./connections.module.css";

const labels = { ready: "Ready", error: "Needs attention", missing: "Setup needed" };

export function ConnectionPanel({
  sql,
  hasGemini,
  hasSupabase,
}: {
  sql: string;
  hasGemini: boolean;
  hasSupabase: boolean;
}) {
  const router = useRouter();
  const { account, refresh } = useWorkspace();
  const [results, setResults] = useState<ConnectionResults>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const providers = [
    {
      key: "gemini",
      name: "Google Gemini",
      icon: <Sparkles size={21} />,
      configured: hasGemini,
      description: "Generate questions, grade your answers and ask Viva for help.",
      url: "https://aistudio.google.com/apikey",
      action: "Get API key",
    },
    {
      key: "supabase",
      name: "Supabase",
      icon: <Database size={21} />,
      configured: hasSupabase,
      description: "Sign in and keep your interviews and reports across devices.",
      url: "https://supabase.com/dashboard",
      action: "Open dashboard",
    },
    {
      key: "github",
      name: "GitHub",
      icon: <GitHub size={21} />,
      configured: true,
      description: "Read public repositories. A token is optional for higher API limits.",
      url: "/new",
      action: "Try a repository",
    },
  ] as const;
  async function check() {
    setBusy(true);
    setError("");
    try {
      setResults(await api<ConnectionResults>("/api/connections", {}));
      router.refresh();
      await refresh();
    } catch (e) {
      setResults(undefined);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Open supabase/schema.sql in your project folder and copy its contents.");
    }
  }
  return (
    <main className="content-page">
      <Breadcrumb title="Connections" />
      <div className={s.heading}>
        <div>
          <h1>Connections</h1>
          <p>Check the services used by this local workspace.</p>
        </div>
        <button className="primary-btn" onClick={check} disabled={busy}>
          <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
          {busy ? "Checking…" : "Check connections"}
        </button>
      </div>
      <section
        className={s.services + " panel"}
        aria-live="polite"
        aria-label="Service status"
        aria-busy={busy}
      >
        {providers.map((p) => {
          const result = results?.[p.key];
          const status = result?.state || (p.configured ? "idle" : "missing");
          return (
            <article key={p.key}>
              <div className={s.icon} data-service={p.key}>
                {p.icon}
              </div>
              <div>
                <div className={s.name}>
                  <h2>{p.name}</h2>
                  <span data-state={status}>
                    {busy ? "Checking" : status === "idle" ? "Unchecked" : labels[status]}
                  </span>
                </div>
                <p>{result?.message || p.description}</p>
              </div>
              <a
                href={p.url}
                target={p.key === "github" ? undefined : "_blank"}
                rel="noreferrer"
                className="text-link"
              >
                {p.action}
                {p.key === "github" ? <ArrowRight size={14} /> : <ArrowUpRight size={15} />}
              </a>
            </article>
          );
        })}
      </section>
      {error && (
        <p role="alert" className="ui-error">
          {error}
        </p>
      )}
      {results?.supabase.state === "ready" && account?.mode !== "supabase" && (
        <div className={s.callout}>
          <span>Sign in before you start a viva to save your results in Supabase.</span>
          <a href="/signup" className="text-link">
            Create account <ArrowRight size={15} />
          </a>
          <a href="/login" className="text-link">
            Sign in <ArrowRight size={15} />
          </a>
        </div>
      )}
      <section className={"panel " + s.instructions}>
        <h2>
          <ShieldCheck size={19} /> Local setup
        </h2>
        <ol>
          <li>
            Open <code>.env.local</code> next to <code>package.json</code>. Keep your keys in this
            private file.
          </li>
          <li>
            Set <code>GEMINI_API_KEY</code> with your Google AI Studio key.
          </li>
          <li>
            In Supabase, open the SQL editor for your project and run the session table script.
            <button className="text-link" onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy SQL"}
            </button>
          </li>
          <li>
            Set <code>NEXT_PUBLIC_SUPABASE_URL</code>, put the publishable key in{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> and the secret key in{" "}
            <code>SUPABASE_SERVICE_ROLE_KEY</code>.
          </li>
          <li>
            Save the file, then click <b>Check connections</b>. The check reads service metadata without
            generating a viva.
          </li>
        </ol>
      </section>
    </main>
  );
}
