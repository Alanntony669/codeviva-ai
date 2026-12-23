import { createBrowserClient } from "@supabase/ssr";

export interface BrowserAuth {
  url: string;
  key: string;
}

/** Only validated public credentials from the server reach this module. */
export function getAuthClient(auth?: BrowserAuth | null) {
  return auth ? createBrowserClient(auth.url, auth.key) : null;
}
