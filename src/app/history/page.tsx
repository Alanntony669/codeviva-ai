"use client";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Breadcrumb, useWorkspace } from "@/components/workspace";
import { SessionRows } from "@/components/sessions";
import s from "../dashboard.module.css";
export default function History() {
  const { loading, sessions } = useWorkspace();
  const [search, setSearch] = useState("");
  const [show, setShow] = useState("all");
  const filtered = sessions.filter(
    (item) =>
      (item.repo + " " + item.difficulty).toLowerCase().includes(search.trim().toLowerCase()) &&
      (show === "all" || (item.score === null) === (show === "active")),
  );
  return (
    <main className="content-page">
      <Breadcrumb title="Session history" />
      <header className={s.header}>
        <h1>Session history</h1>
        <Link className="primary-btn" href="/new">
          <Plus size={16} />
          New viva
        </Link>
      </header>
      <section className={"panel " + s.recent}>
        <div className={s.historyTools}>
          <input
            className="ui-field"
            type="search"
            placeholder="Search by repository or difficulty"
            aria-label="Search sessions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            aria-label="Filter status"
            value={show}
            onChange={(e) => setShow(e.target.value)}
            className="ui-field"
          >
            <option value="all">All sessions</option>
            <option value="active">In progress</option>
            <option value="completed">Completed</option>
          </select>
        </div>
        {filtered.length ? (
          <SessionRows sessions={filtered} />
        ) : (
          <div className={s.empty}>
            {loading
              ? "Loading sessions…"
              : sessions.length
                ? "No matches found. Try another search."
                : "Your interviews and reports will appear here."}
          </div>
        )}
      </section>
    </main>
  );
}
