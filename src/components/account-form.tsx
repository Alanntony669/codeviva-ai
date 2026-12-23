"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, CheckCircle2, CirclePlay, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { signIn, signUp } from "@/lib/account";
import { errorMessage } from "@/lib/client";
import { Brand } from "./workspace";
import s from "./account.module.css";

export function AccountForm({ signup, local }: { signup: boolean; local: boolean }) {
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [emailSent, setEmailSent] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    setBusy(true);
    setError("");
    try {
      const result = signup
        ? await signUp(String(form.get("name")), email, password)
        : await signIn(email, password);
      if (result) window.location.assign("/");
      else {
        setEmailSent(email);
        setBusy(false);
      }
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <main className={s.auth}>
      <section className={s.authPanel}>
        <Brand />
        {emailSent ? (
          <div className={s.confirm}>
            <CheckCircle2 size={34} />
            <h1>Check your inbox</h1>
            <p>Confirm your email using the link sent to {emailSent}, then sign in.</p>
            <Link href="/login" className="primary-btn">
              Back to sign in
            </Link>
          </div>
        ) : (
          <>
            <h1>{signup ? "Create your account" : "Welcome back"}</h1>
            <p>
              {signup
                ? "Save your vivas and track your interview readiness."
                : "Sign in to continue your interview practice."}
            </p>
            <form onSubmit={submit}>
              {signup && (
                <label>
                  Full name
                  <input
                    className="ui-field"
                    type="text"
                    name="name"
                    placeholder="Your name"
                    required
                    autoComplete="name"
                    maxLength={80}
                  />
                </label>
              )}
              <label>
                Email address
                <input
                  className="ui-field"
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  maxLength={254}
                />
              </label>
              <label>
                Password
                <span className={s.password}>
                  <input
                    className="ui-field"
                    name="password"
                    required
                    placeholder={signup ? "At least 8 characters" : "Enter your password"}
                    autoComplete={signup ? "new-password" : "current-password"}
                    minLength={signup ? 8 : undefined}
                    maxLength={128}
                    type={show ? "text" : "password"}
                  />
                  <button
                    type="button"
                    aria-label={show ? "Hide password" : "Show password"}
                    onClick={() => setShow((v) => !v)}
                  >
                    {show ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </label>
              {error && (
                <div className="ui-error" role="alert">
                  {error}
                </div>
              )}
              <button type="submit" className="primary-btn" disabled={busy}>
                {signup ? "Create account" : "Sign in"}
                {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={17} />}
              </button>
              <small>
                {local
                  ? "Local account · Your profile is saved on this computer."
                  : "Supabase · Your vivas are saved to your account."}
              </small>
            </form>
            <div className={s.switch}>
              {signup ? "Already have an account?" : "New to CodeViva?"}{" "}
              <Link href={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Sign up"}</Link>
            </div>
            <div className={s.or}>or</div>
            <Link href="/demo" className="ui-btn">
              <CirclePlay size={17} /> Explore demo
            </Link>
          </>
        )}
        <Link href="/" className={s.back}>
          Back to dashboard
        </Link>
      </section>
    </main>
  );
}
