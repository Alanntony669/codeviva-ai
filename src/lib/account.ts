import type { User } from "@supabase/supabase-js";
import { difficulties, type Difficulty, type QuestionCount } from "@/types";
import { getAuthClient, type BrowserAuth } from "./auth";
import { api } from "./client";

export type Account = {
  id: string;
  name: string;
  email: string;
  mode: "local" | "supabase" | "demo";
  difficulty: Difficulty;
  questionCount: QuestionCount;
};

export type Preferences = Pick<Account, "name" | "difficulty" | "questionCount">;
export type AccountAction =
  | { action: "signup"; name: string; email: string; password: string }
  | { action: "signin"; email: string; password: string }
  | { action: "signout" }
  | ({ action: "update" } & Preferences);
export interface AccountResponse {
  account: Account | null;
  auth?: BrowserAuth | null;
}

function profile(user: User): Account {
  const { name, difficulty, questionCount } = user.user_metadata;
  const email = user.email || "";
  return {
    id: user.id,
    mode: "supabase",
    email,
    name: typeof name === "string" && name.trim() ? name.trim() : email.split("@")[0],
    difficulty: difficulties.find((level) => level === difficulty) ?? difficulties[0],
    questionCount: questionCount === 10 ? 10 : 5,
  };
}

async function localAction(action: AccountAction): Promise<Account> {
  const { account } = await api<AccountResponse>("/api/account", action);
  if (!account) throw new Error("Please sign in again.");
  return account;
}

const identity = () => api<AccountResponse>("/api/account");

export async function currentAccount(): Promise<Account | null> {
  const { account, auth } = await identity();
  if (account) return account;
  const client = getAuthClient(auth);
  if (!client) return null;
  // Display information only. Session storage verifies identity with Auth on the server.
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session ? profile(data.session.user) : null;
}

export async function exitDemo(): Promise<void> {
  await api<AccountResponse>("/api/account", { action: "exitDemo" });
}

function displayName(name: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) throw new Error("Enter a name of 1 to 80 characters.");
  return trimmed;
}

export async function signUp(name: string, email: string, password: string): Promise<Account | null> {
  name = displayName(name);
  email = email.trim();
  if (password.length < 8 || password.length > 128)
    throw new Error("Use a password of 8 to 128 characters.");
  const client = getAuthClient((await identity()).auth);
  if (!client) return localAction({ action: "signup", name, email, password });
  await exitDemo();
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: window.location.origin + "/",
      data: { name, difficulty: difficulties[0], questionCount: 5 },
    },
  });
  if (error) throw error;
  return data.session ? profile(data.session.user) : null;
}

export async function signIn(email: string, password: string): Promise<Account> {
  email = email.trim();
  const client = getAuthClient((await identity()).auth);
  if (!client) return localAction({ action: "signin", email, password });
  await exitDemo();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return profile(data.user);
}

export async function signOut(): Promise<void> {
  const { account, auth } = await identity();
  if (account?.mode === "demo") return exitDemo();
  const client = getAuthClient(auth);
  if (!client) {
    await api<AccountResponse>("/api/account", { action: "signout" });
    return;
  }
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw error;
}

export async function updateAccount(data: Preferences): Promise<Account> {
  const prefs = {
    name: displayName(data.name),
    difficulty: data.difficulty,
    questionCount: data.questionCount,
  };
  const { account, auth } = await identity();
  if (account?.mode === "demo") throw new Error("The demo profile is read-only.");
  const client = getAuthClient(auth);
  if (!client) return localAction({ action: "update", ...prefs });
  const { data: updated, error } = await client.auth.updateUser({ data: prefs });
  if (error) throw error;
  return profile(updated.user);
}
