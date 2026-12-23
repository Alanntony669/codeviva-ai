import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { AppError } from "./errors";

// Local testing can opt in to re-reading a private file while next start is running.
// A hosted installation uses only the process environment.
export function localSetup() {
  return process.env.CODEVIVA_LOCAL_SETUP === "1";
}

export function settings() {
  let file: Record<string, string | undefined> = {};
  if (localSetup()) {
    try {
      file = parseEnv(readFileSync(join(process.cwd(), ".env.local"), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new AppError(503, "Unable to read the local settings file.", "CONFIG_ERROR");
      }
    }
  }
  // Dynamic lookups keep even the public settings out of compiled bundles.
  const read = (name: string) => (file[name] ?? process.env[name] ?? "").trim();
  return {
    geminiKey: read("GEMINI_API_KEY"),
    model: read("GEMINI_MODEL") || "gemini-helium",
    githubToken: read("GITHUB_TOKEN"),
    supabaseUrl: read("NEXT_PUBLIC_SUPABASE_URL").replace(/\/+$/, ""),
    publishableKey: read("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    secretKey: read("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

export type Settings = ReturnType<typeof settings>;

function legacyRole(key: string) {
  try {
    const parts = key.split(".");
    if (parts.length === 3) return JSON.parse(Buffer.from(parts[1], "base64url").toString()).role;
  } catch {
    // Only a key of the expected type may be exposed to the browser.
  }
}

export function supabaseIssue({ supabaseUrl, publishableKey, secretKey }: Settings) {
  if (!supabaseUrl || !publishableKey || !secretKey)
    return "Add the Supabase project URL, publishable key and server secret key to .env.local.";
  if (
    !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl) &&
    !/^http:\/\/(?:localhost|127\.0\.0\.1):\d{1,5}$/.test(supabaseUrl)
  )
    return "Use the Supabase project URL, such as https://your-project.supabase.co.";
  if (!/^sb_publishable_[\w-]+$/.test(publishableKey) && legacyRole(publishableKey) !== "anon")
    return "Use a publishable or legacy anon key in NEXT_PUBLIC_SUPABASE_ANON_KEY.";
  if (!/^sb_secret_[\w-]+$/.test(secretKey) && legacyRole(secretKey) !== "service_role")
    return "Use a secret or legacy service_role key in SUPABASE_SERVICE_ROLE_KEY.";
  return null;
}

export function supabaseConfig(config = settings()) {
  const { supabaseUrl, publishableKey, secretKey } = config;
  if (!supabaseUrl && !publishableKey && !secretKey) return null;
  const issue = supabaseIssue(config);
  if (issue) throw new AppError(503, issue, "STORAGE_UNCONFIGURED");
  // Explicit allowlist. This is the only config object sent to the browser.
  return { url: supabaseUrl, key: publishableKey };
}
