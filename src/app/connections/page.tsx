import { readFile } from "node:fs/promises";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { localHost } from "@/lib/server/local-account";
import { localSetup, settings } from "@/lib/server/settings";
import { ConnectionPanel } from "./panel";

export default async function Connections() {
  const host = (await headers()).get("host");
  if (!localSetup() || !localHost(host)) notFound();
  const config = settings();
  const sql = await readFile("supabase/schema.sql", "utf8");
  return (
    <ConnectionPanel
      sql={sql}
      hasGemini={!!config.geminiKey}
      hasSupabase={!!(config.publishableKey && config.supabaseUrl && config.secretKey)}
    />
  );
}
