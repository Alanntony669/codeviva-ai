import type { ErrorResponse } from "@/types";

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = "REQUEST_FAILED",
  ) {
    super(message);
  }
}

export function errorBody(error: unknown): ErrorResponse {
  if (error instanceof AppError) return { error: error.message, code: error.code };
  console.error("Unexpected request failure", error instanceof Error ? error.name : "unknown");
  return { error: "Something went wrong on the server. Please try again.", code: "SERVER_ERROR" };
}

export function errorResponse(error: unknown): Response {
  return Response.json(errorBody(error), {
    status: error instanceof AppError ? error.status : 500,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AppError(403, "Please send this request from CodeViva.");
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new AppError(415, "Send a JSON request.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new AppError(400, "A request body is required.");
  const decoder = new TextDecoder();
  let raw = "",
    size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 64000) {
      await reader.cancel();
      throw new AppError(413, "This request is too large.");
    }
    raw += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(raw + decoder.decode()) as unknown;
  } catch {
    throw new AppError(400, "Check your JSON request and try again.");
  }
}

// Bound paid requests in a single server instance. Use shared rate limiting at a public edge.
const buckets = new Map<string, { reset: number; used: number }>();
export function limit(request: Request, name: string, max: number) {
  const now = Date.now();
  const ip =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0] ??
    "localhost";
  const key = name + "/" + ip.slice(0, 90);
  const entry = buckets.get(key);
  if (entry && entry.reset > now) {
    if (++entry.used > max)
      throw new AppError(429, "Too many requests. Please wait a minute and try again.", "BUSY");
  } else {
    if (buckets.size >= 5000) buckets.delete(buckets.keys().next().value!);
    buckets.set(key, { reset: now + 60_000, used: 1 });
  }
}
