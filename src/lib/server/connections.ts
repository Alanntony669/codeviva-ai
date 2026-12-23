import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { settings, supabaseIssue, type Settings } from "./settings";

export type Result = { state: "ready" | "missing" | "error"; message: string };
export type ConnectionResults = Record<"gemini" | "supabase" | "github", Result>;

const ready = (message: string): Result => ({ state: "ready", message });
const missing = (message: string): Result => ({ state: "missing", message });
const error = (message: string): Result => ({ state: "error", message });

async function gemini({ geminiKey, model }: Settings): Promise<Result> {
  if (!geminiKey)
    return missing("Set GEMINI_API_KEY in .env.local to enable AI questions, grading and hints.");
  try {
    const client = new GoogleGenAI({ apiKey: geminiKey, httpOptions: { timeout: 12000 } });
    const info = await client.models.get({ model });
    if (info.supportedActions && !info.supportedActions.includes("generateContent"))
      return error("This model does not support content generation. Check GEMINI_MODEL.");
    return ready("Google accepted the key and returned the configured model.");
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status === 404) return error("The model was not found. Check GEMINI_MODEL and project access.");
    if (status === 429) return error("Gemini reached a rate limit. Check your quota or retry later.");
    if ([400, 401, 403].includes(status ?? 0))
      return error(
        "Check your Gemini API key and its project permissions. New keys may take a minute to activate.",
      );
    return error("Couldn’t reach Gemini. Check your connection and try again.");
  }
}

async function github({ githubToken }: Settings): Promise<Result> {
  try {
    const res = await fetch("https://api.github.com/rate_limit", {
      headers: {
        Accept: "application/vnd.github+json",
        ...(githubToken ? { Authorization: "Bearer " + githubToken } : {}),
      },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
      cache: "no-store",
    });
    if (res.status === 401)
      return error("GitHub rejected GITHUB_TOKEN. Replace it or clear it for public access.");
    if (!res.ok) return error("GitHub rejected the request. Check your API limits and try again.");
    const {
      resources: {
        core: { remaining },
      },
    } = await res.json();
    if (!Number.isInteger(remaining) || remaining < 3)
      return error("GitHub has too few requests left. Wait for the limit to reset or set GITHUB_TOKEN.");
    return ready("Public repositories available. " + remaining + " API requests remaining.");
  } catch {
    return error("Couldn’t reach GitHub. Check your connection and try again.");
  }
}

async function supabase(config: Settings): Promise<Result> {
  const { supabaseUrl, publishableKey, secretKey } = config;
  const issue = supabaseIssue(config);
  if (issue) return !supabaseUrl || !publishableKey || !secretKey ? missing(issue) : error(issue);
  try {
    const signal = AbortSignal.timeout(12000);
    const auth = await fetch(supabaseUrl + "/auth/v1/settings", {
      headers: { apikey: publishableKey },
      signal,
      cache: "no-store",
      redirect: "error",
    });
    if (!auth.ok)
      return error("Check the project URL and publishable key. Make sure the project is active.");
    const authSettings = await auth.json();
    if (authSettings.external?.email === false)
      return error("Enable email sign-in under Authentication in Supabase.");
    // Zero-row reads verify all required columns without downloading anyone’s data.
    const check = (key: string) =>
      createClient(supabaseUrl, key, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
        global: {
          fetch: (url, options) => fetch(url, { ...options, cache: "no-store", redirect: "error" }),
        },
      })
        .from("viva_sessions")
        .select("id,owner_id,created_at,revision,summary,payload")
        .limit(0)
        .abortSignal(signal);
    const server = await check(secretKey);
    if (server.status === 401)
      return error("The Supabase server key was rejected. Use the secret key for this project.");
    if (server.error)
      return error("Check the server key and run supabase/schema.sql in your project’s SQL editor.");
    const browser = await check(publishableKey);
    if (!browser.error)
      return error("Browser access to session data needs to be restricted. Run supabase/schema.sql.");
    if (browser.status !== 401 && browser.status !== 403)
      return error("Couldn’t verify browser access restrictions. Retry the check.");
    return ready(
      authSettings.disable_signup
        ? "Session storage available. New signups are disabled in Supabase."
        : "Email authentication and protected session storage are available.",
    );
  } catch {
    return error("Couldn’t reach Supabase. Check the project URL and try again.");
  }
}

export async function checkConnections(config = settings()): Promise<ConnectionResults> {
  const [ai, db, git] = await Promise.all([gemini(config), supabase(config), github(config)]);
  return { gemini: ai, supabase: db, github: git };
}
