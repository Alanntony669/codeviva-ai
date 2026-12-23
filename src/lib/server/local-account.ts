import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cookies, headers } from "next/headers";
import type { Account, AccountAction } from "@/lib/account";
import type { SessionSummary, StoredSession } from "@/types";
import { AppError } from "./errors";

const cookieName = "codeviva-login";
const lifetime = 30 * 24 * 60 * 60;

// Only the local demo uses SQLite. Open on demand so Supabase and guest use
// never need a writable filesystem. Keep hashing outside the DB connection.
function withDatabase<T>(run: (db: DatabaseSync) => T): T {
  let db: DatabaseSync | undefined;
  try {
    const folder = join(process.cwd(), ".codeviva");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    db = new DatabaseSync(join(folder, "local.sqlite"));
    db.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
        salt TEXT NOT NULL, password_hash TEXT NOT NULL,
        difficulty TEXT NOT NULL DEFAULT 'College Viva',
        question_count INTEGER NOT NULL DEFAULT 5 CHECK (question_count IN (5,10))
      );
      CREATE TABLE IF NOT EXISTS logins (
        digest TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS vivas (
        id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL, revision INTEGER NOT NULL, summary TEXT NOT NULL, payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS recent_vivas ON vivas(owner_id, created_at DESC);
    `);
    return run(db);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(503, "Check that the app can write to its .codeviva folder.", "LOCAL_STORAGE");
  } finally {
    db?.close();
  }
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function localHost(host: string | null) {
  return !!host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(host);
}

async function loginDigest() {
  const token = (await cookies()).get(cookieName)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

export async function localAccount(): Promise<Account | null> {
  const token = await loginDigest();
  if (!token || !localHost((await headers()).get("host"))) return null;
  return withDatabase((db) => {
    const row = db
      .prepare(
        `
      SELECT id, name, email, difficulty, question_count AS questionCount, 'local' AS mode
      FROM users JOIN logins ON users.id = logins.owner_id
      WHERE logins.digest = ? AND expires_at > ?
    `,
      )
      .get(token, Date.now());
    return row ? (row as Account) : null;
  });
}

async function issueLogin(id: string, previous: string | null) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  withDatabase((db) => {
    db.prepare("DELETE FROM logins WHERE expires_at <= ? OR digest = ?").run(now, previous);
    db.prepare("INSERT INTO logins (digest, owner_id, expires_at) VALUES (?, ?, ?)").run(
      digest(token),
      id,
      now + lifetime * 1000,
    );
  });
  (await cookies()).set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: (await headers()).get("x-forwarded-proto") === "https",
    maxAge: lifetime,
  });
}

export async function applyLocalAction(input: AccountAction): Promise<Account | null> {
  const previous = await loginDigest();
  if (input.action === "signout") {
    if (previous) withDatabase((db) => db.prepare("DELETE FROM logins WHERE digest = ?").run(previous));
    (await cookies()).delete(cookieName);
    return null;
  }
  if (input.action === "update") {
    const user = await localAccount();
    if (!user) throw new AppError(401, "Please sign in again to save your profile.", "AUTH_EXPIRED");
    withDatabase((db) =>
      db
        .prepare("UPDATE users SET name = ?, difficulty = ?, question_count = ? WHERE id = ?")
        .run(input.name, input.difficulty, input.questionCount, user.id),
    );
  } else if (input.action === "signup") {
    const id = randomUUID();
    const salt = randomBytes(16).toString("hex");
    const hash = await derive(input.password, salt);
    const inserted = withDatabase((db) =>
      db
        .prepare(
          "INSERT INTO users (id, name, email, salt, password_hash) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING",
        )
        .run(id, input.name, input.email, salt, hash.toString("hex")),
    );
    if (!inserted.changes) {
      throw new AppError(
        409,
        "An account with this email already exists. Sign in instead.",
        "EMAIL_TAKEN",
      );
    }
    await issueLogin(id, previous);
  } else {
    const user = withDatabase((db) =>
      db.prepare("SELECT id, password_hash, salt FROM users WHERE email = ?").get(input.email),
    );
    // Spend the same effort on an unknown email as on an incorrect password.
    const key = await derive(input.password, String(user?.salt ?? randomBytes(16).toString("hex")));
    const expected = user ? Buffer.from(String(user.password_hash), "hex") : Buffer.alloc(key.length);
    if (!timingSafeEqual(key, expected) || !user) {
      throw new AppError(401, "The email or password is incorrect.", "BAD_CREDENTIALS");
    }
    await issueLogin(String(user.id), previous);
  }
  return localAccount();
}

export const localVivas = {
  create(owner: string, session: StoredSession, summary: SessionSummary, revision: number) {
    return withDatabase(
      (db) =>
        db
          .prepare(
            `
      INSERT INTO vivas (id, owner_id, created_at, revision, summary, payload)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
    `,
          )
          .run(
            session.id,
            owner,
            session.createdAt,
            revision,
            JSON.stringify(summary),
            JSON.stringify(session),
          ).changes,
    );
  },
  list(owner: string, limit: number): SessionSummary[] {
    return withDatabase((db) =>
      db
        .prepare("SELECT summary FROM vivas WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?")
        .all(owner, limit)
        .map((row) => JSON.parse(String(row.summary)) as SessionSummary),
    );
  },
  get(owner: string, id: string): StoredSession | null {
    return withDatabase((db) => {
      const row = db.prepare("SELECT payload FROM vivas WHERE owner_id = ? AND id = ?").get(owner, id);
      return row ? (JSON.parse(String(row.payload)) as StoredSession) : null;
    });
  },
  save(owner: string, session: StoredSession, summary: SessionSummary, revision: number) {
    return withDatabase(
      (db) =>
        db
          .prepare(
            `
      UPDATE vivas SET revision = ?, summary = ?, payload = ?
      WHERE owner_id = ? AND id = ? AND revision = ?
    `,
          )
          .run(
            revision,
            JSON.stringify(summary),
            JSON.stringify(session),
            owner,
            session.id,
            revision - 1,
          ).changes,
    );
  },
};
