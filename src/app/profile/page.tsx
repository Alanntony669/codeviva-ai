"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Check, ChevronRight, LoaderCircle, LogOut, Settings2, UserRound } from "lucide-react";
import { useWorkspace, Avatar, Breadcrumb } from "@/components/workspace";
import { signOut, updateAccount, type Account } from "@/lib/account";
import { errorMessage } from "@/lib/client";
import { difficulties, type Difficulty } from "@/types";
import s from "@/components/account.module.css";

export default function Profile() {
  const { account, loading } = useWorkspace();
  if (loading) return <div className="loading-view">Loading profile…</div>;
  return (
    <main className="content-page">
      <Breadcrumb title="My profile" />
      <h1>My profile</h1>
      <div className={"panel " + s.identity}>
        <Avatar large account={account} />
        <div>
          <h2>{account?.name ?? "Guest"}</h2>
          <p>{account?.email ?? "You’re practicing as a guest."}</p>
        </div>
        <span>
          {account?.mode === "demo"
            ? "Demo profile"
            : account?.mode === "local"
              ? "Local account"
              : account
                ? "Signed in"
                : "Guest mode"}
        </span>
      </div>
      {account ? (
        <ProfileForm key={account.id} account={account} />
      ) : (
        <div className={"panel " + s.guest}>
          <h2>Keep your practice history</h2>
          <p>
            Sign up to save future reports and set your preferred difficulty. Guest history is separate
            and expires within 24 hours or when the server restarts.
          </p>
          <div className="flex gap-2 flex-wrap">
            <Link href="/signup" className="primary-btn">
              Create account
            </Link>
            <Link href="/login" className="ui-btn">
              Sign in
            </Link>
            <Link href="/demo" className="ui-btn">
              Explore demo
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}

function ProfileForm({ account }: { account: Account }) {
  const { refresh, sessions } = useWorkspace();
  const [name, setName] = useState(account.name);
  const [difficulty, setDifficulty] = useState(account.difficulty);
  const [count, setCount] = useState(account.questionCount);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const demo = account.mode === "demo";
  const changed =
    name.trim() !== account.name || count !== account.questionCount || difficulty !== account.difficulty;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (demo || !changed || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await updateAccount({ name, difficulty, questionCount: count });
      setName(saved.name);
      await refresh();
      setMessage("Profile saved");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    setBusy(true);
    setError("");
    try {
      await signOut();
      window.location.assign("/");
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  const completed = sessions.filter((row) => row.score !== null);
  return (
    <div className={s.profileGrid}>
      <form onSubmit={save} onChange={() => setMessage("")} className={"panel " + s.profile}>
        <h2>
          <UserRound size={17} />
          Personal details
        </h2>
        <label>
          Full name
          <input
            type="text"
            value={name}
            disabled={demo}
            autoComplete="name"
            required
            maxLength={80}
            className="ui-field"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Email address
          <input type="email" className="ui-field" readOnly value={account.email} />
        </label>
        <h2>
          <Settings2 size={17} />
          Interview preferences
        </h2>
        <label>
          Default difficulty
          <select
            className="ui-field"
            value={difficulty}
            disabled={demo}
            onChange={(e) => setDifficulty(e.target.value as Difficulty)}
          >
            {difficulties.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <fieldset disabled={demo}>
          <legend>Questions per viva</legend>
          <div className={s.radios}>
            {([5, 10] as const).map((n) => (
              <label key={n}>
                <input type="radio" name="count" checked={count === n} onChange={() => setCount(n)} />
                {n} questions
              </label>
            ))}
          </div>
        </fieldset>
        {demo ? (
          <p>
            This demo profile is read-only.{" "}
            <Link href="/signup" className="text-link">
              Create your own account
            </Link>{" "}
            to save preferences.
          </p>
        ) : (
          <div className="flex gap-3 items-center flex-wrap">
            <button type="submit" className="primary-btn" disabled={busy || !changed || !name.trim()}>
              {busy ? <LoaderCircle size={15} className="animate-spin" /> : null} Save changes
            </button>
            {message && (
              <span role="status" className="flex text-sm items-center gap-1 text-emerald-700">
                <Check size={15} />
                {message}
              </span>
            )}
          </div>
        )}
        {error && (
          <div role="alert" className="ui-error">
            {error}
          </div>
        )}
      </form>
      <div className={s.side}>
        <div className="panel">
          <h2>Practice summary</h2>
          <dl>
            <div>
              <dt>Completed vivas</dt>
              <dd>{completed.length}</dd>
            </div>
            <div>
              <dt>Best score</dt>
              <dd>{completed.length ? Math.max(...completed.map((s) => s.score!)) + "%" : "—"}</dd>
            </div>
            <div>
              <dt>In progress</dt>
              <dd>{sessions.length - completed.length}</dd>
            </div>
          </dl>
          <Link href="/history" className="text-link">
            View history <ChevronRight size={15} />
          </Link>
        </div>
        <div className="panel">
          <h2>{demo ? "Demo workspace" : "Account access"}</h2>
          <p>
            {demo
              ? "Explore sample reports without changing your own history."
              : account.mode === "local"
                ? "This account and its practice history are saved on this computer."
                : "Your profile and reports are saved to your Supabase account."}
          </p>
          <button onClick={disconnect} disabled={busy} className="ui-btn">
            <LogOut size={16} />
            {demo ? "Exit demo" : "Sign out"}
          </button>
        </div>
      </div>
    </div>
  );
}
