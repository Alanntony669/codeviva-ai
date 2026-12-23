import type { AnalyzeRequest, AnalyzeResponse, ErrorResponse } from "@/types";
export async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    url,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || "Request failed. Please try again.");
  return data as T;
}
export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Please check your connection and try again.";
}
export async function analyze(body: AnalyzeRequest, onStep: (step: number) => void): Promise<string> {
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || "Unable to analyze that repository.");
  }
  if (!res.body) throw new Error("Analysis stream unavailable. Please try again.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    pending += chunk.value;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const event = JSON.parse(line) as AnalyzeResponse | { step: number } | ErrorResponse;
      if ("error" in event) throw new Error(event.error);
      if ("sessionId" in event) return event.sessionId;
      if ("step" in event) onStep(event.step);
    }
  }
  throw new Error("Analysis was interrupted. Check your connection and retry.");
}
