import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, isAuthSessionMissingError, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Answer, Session, SessionSummary, StoredSession } from "@/types";
import { AppError } from "./errors";
import { localAccount, localVivas } from "./local-account";
import { settings, supabaseConfig } from "./settings";

type Row = {
  id: string;
  owner_id: string;
  created_at: string;
  revision: number;
  summary: SessionSummary;
  payload: StoredSession;
};
type Database = {
  public: {
    Tables: { viva_sessions: { Row: Row; Insert: Row; Update: Partial<Row>; Relationships: [] } };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};
type Owner =
  | { kind: "guest"; id: string; cache: GuestCache }
  | { kind: "local"; id: string }
  | { kind: "account"; id: string; db: SupabaseClient<Database> };

const guestCookie = "codeviva-guest";
const guestLifetime = 24 * 60 * 60;
const historyLimit = 50;
const guestLimit = 256;
type GuestEntry = { owner: string; expires: number; session: StoredSession };
type GuestCache = Map<string, GuestEntry>;
// Share across route bundles, but never evict a real session to seed the demo.
const memory = globalThis as typeof globalThis & { vivaGuests?: GuestCache; vivaPreviews?: GuestCache };
const guests = (memory.vivaGuests ??= new Map<string, GuestEntry>());
const previews = (memory.vivaPreviews ??= new Map<string, GuestEntry>());

function pruneGuests(cache: GuestCache) {
  const now = Date.now();
  for (const [id, entry] of cache) {
    if (entry.expires <= now) cache.delete(id);
  }
}

const notFound = () =>
  new AppError(
    404,
    "This session expired or belongs to a different browser or account.",
    "SESSION_NOT_FOUND",
  );
const conflict = () =>
  new AppError(409, "This session has changed. Reload to see the current question.", "SESSION_CONFLICT");
const storageError = () =>
  new AppError(
    503,
    "Could not access saved vivas. Check the Supabase connection and run supabase/schema.sql.",
    "STORAGE_ERROR",
  );

async function owner(createGuest = false): Promise<Owner | null> {
  const jar = await cookies();
  const preview = jar.get("codeviva-preview")?.value;
  if (preview && z.uuid().safeParse(preview).success) {
    pruneGuests(previews);
    return { kind: "guest", id: preview, cache: previews };
  }
  const config = settings();
  const auth = supabaseConfig(config);
  if (auth) {
    const client = createServerClient(auth.url, auth.key, {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (updates) => {
          for (const { name, value, options } of updates) jar.set(name, value, options);
        },
      },
    });
    // Verify with Auth. Never use an identity supplied by the request body.
    const { data, error } = await client.auth.getUser();
    if (error && !isAuthSessionMissingError(error)) {
      if (!error.status || error.status >= 500) throw storageError();
      throw new AppError(401, "Your sign-in expired. Please sign in again.", "AUTH_EXPIRED");
    }
    if (data.user) {
      // An independent client keeps user cookies away from the service credential.
      const db = createClient<Database>(auth.url, config.secretKey, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      });
      return { kind: "account", id: data.user.id, db };
    }
  } else {
    const local = await localAccount();
    if (local) return { kind: "local", id: local.id };
  }
  pruneGuests(guests);
  const candidate = jar.get(guestCookie)?.value;
  const id = candidate && z.uuid().safeParse(candidate).success ? candidate : undefined;
  if (!createGuest) return id ? { kind: "guest", id, cache: guests } : null;
  const guest = id ?? randomUUID();
  jar.set(guestCookie, guest, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: guestLifetime,
    secure: (await headers()).get("x-forwarded-proto") === "https",
  });
  return { kind: "guest", id: guest, cache: guests };
}

function summary(session: StoredSession): SessionSummary {
  const { id, repo, difficulty, questionCount, sample, createdAt, answers, report } = session;
  return {
    id,
    repo,
    difficulty,
    questionCount,
    sample,
    createdAt,
    answered: answers.length,
    score: report?.score ?? null,
  };
}

export function publicSession(session: StoredSession): Session {
  const questions = session.questions.map(
    ({ id, questionText, targetFile, codeSnippet, focusArea, startLine }) => ({
      id,
      questionText,
      targetFile,
      codeSnippet,
      focusArea,
      startLine,
    }),
  );
  return { ...session, questions };
}

// One revision for starting, one for each answer, and one for the final report.
// Each transition compares the previous revision before committing a write.
function revision(session: StoredSession) {
  const started = session.questionStartedAt !== null || session.answers.length > 0;
  return Number(started) + session.answers.length + Number(session.report !== null);
}

/** Resolve auth and set cookies before the analysis response starts streaming. */
export async function sessionCreator(): Promise<(session: StoredSession) => Promise<void>> {
  const user = await owner(true);
  if (!user) throw storageError();
  // Fail early if the session table or service key is missing, before calling Gemini.
  if (user.kind === "account") {
    const { error } = await user.db
      .from("viva_sessions")
      .select("id,owner_id,created_at,revision,summary,payload")
      .eq("owner_id", user.id)
      .limit(0);
    if (error) throw storageError();
  }
  return async (session) => {
    if (user.kind === "local") {
      if (!localVivas.create(user.id, session, summary(session), revision(session))) throw conflict();
      return;
    }
    if (user.kind === "guest") {
      const { cache } = user;
      pruneGuests(cache);
      if (cache.has(session.id)) throw conflict();
      if (cache.size >= guestLimit) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
      cache.set(session.id, {
        owner: user.id,
        expires: Date.now() + guestLifetime * 1000,
        session: structuredClone(session),
      });
      return;
    }
    const { error } = await user.db.from("viva_sessions").insert({
      id: session.id,
      owner_id: user.id,
      created_at: session.createdAt,
      revision: revision(session),
      summary: summary(session),
      payload: session,
    });
    if (error) throw storageError();
  };
}

export async function createSession(session: StoredSession): Promise<void> {
  const create = await sessionCreator();
  await create(session);
}

export async function listSessions(): Promise<SessionSummary[]> {
  const user = await owner();
  if (!user) return [];
  if (user.kind === "local") return localVivas.list(user.id, historyLimit);
  if (user.kind === "guest") {
    return [...user.cache.values()]
      .filter((entry) => entry.owner === user.id)
      .map((entry) => summary(entry.session))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, historyLimit);
  }
  const { data, error } = await user.db
    .from("viva_sessions")
    .select("summary")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false })
    .limit(historyLimit);
  if (error) throw storageError();
  return data.map((row) => row.summary);
}

export async function getSession(id: string): Promise<StoredSession> {
  if (!z.uuid().safeParse(id).success) throw notFound();
  const user = await owner();
  if (!user) throw notFound();
  if (user.kind === "local") {
    const session = localVivas.get(user.id, id);
    if (!session) throw notFound();
    return session;
  }
  if (user.kind === "guest") {
    const entry = user.cache.get(id);
    if (!entry || entry.owner !== user.id) throw notFound();
    return structuredClone(entry.session);
  }
  const { data, error } = await user.db
    .from("viva_sessions")
    .select("payload")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (error) throw storageError();
  if (!data) throw notFound();
  return data.payload;
}

export async function saveSession(session: StoredSession): Promise<void> {
  const user = await owner();
  if (!user) throw notFound();
  const next = revision(session);
  if (user.kind === "local") {
    if (!localVivas.save(user.id, session, summary(session), next)) throw conflict();
    return;
  }
  if (user.kind === "guest") {
    const entry = user.cache.get(session.id);
    if (!entry || entry.owner !== user.id) throw notFound();
    if (revision(entry.session) !== next - 1) throw conflict();
    entry.session = structuredClone(session);
    return;
  }
  const { data, error } = await user.db
    .from("viva_sessions")
    .update({ revision: next, summary: summary(session), payload: session })
    .eq("id", session.id)
    .eq("owner_id", user.id)
    .eq("revision", next - 1)
    .select("id")
    .maybeSingle();
  if (error) throw storageError();
  if (!data) throw conflict();
}

export function advanceSession(
  session: StoredSession,
  command: { start: true } | Answer,
  now = Date.now(),
): StoredSession {
  const current = session.questions[session.answers.length];
  const stamp = new Date(now).toISOString();
  if ("start" in command) {
    if (session.questionStartedAt || !current || session.report) return session;
    return { ...session, questionStartedAt: stamp };
  }
  if (!current || session.report || command.questionId !== current.id || !session.questionStartedAt) {
    throw conflict();
  }
  const deadline = Date.parse(session.questionStartedAt) + session.secondsPerQuestion * 1000;
  // Allow the browser's countdown submission a short network grace period.
  const answer: Answer = {
    questionId: current.id,
    text: now > deadline + 5000 ? "" : command.text.trim(),
    timedOut: command.timedOut || now >= deadline,
  };
  const answers = [...session.answers, answer];
  return {
    ...session,
    answers,
    questionStartedAt: answers.length < session.questions.length ? stamp : null,
  };
}
