import { z } from "zod";
import type { StoredSession } from "@/types";
import { AppError, errorResponse, readJson } from "@/lib/server/errors";
import { advanceSession, getSession, publicSession, saveSession } from "@/lib/server/store";

type Context = { params: Promise<{ id: string }> };
const submission = z.union([
  z.strictObject({ start: z.literal(true) }),
  z.strictObject({ questionId: z.string().min(1), text: z.string().max(8000), timedOut: z.boolean() }),
]);

function respond(session: StoredSession) {
  return Response.json(publicSession(session), {
    headers: { "Cache-Control": "private, no-store", Date: new Date().toUTCString() },
  });
}

export async function GET(_request: Request, context: Context) {
  try {
    return respond(await getSession((await context.params).id));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const parsed = submission.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new AppError(
        400,
        "Check the question ID and limit your answer to 8,000 characters.",
        "INVALID_ANSWER",
      );
    }
    const { id } = await context.params;
    const session = await getSession(id);
    const next = advanceSession(session, parsed.data);
    if (next !== session) {
      try {
        await saveSession(next);
      } catch (error) {
        // Multiple tabs and development Strict Mode can start the same viva.
        if ("start" in parsed.data && error instanceof AppError && error.status === 409) {
          return respond(await getSession(id));
        }
        throw error;
      }
    }
    return respond(next);
  } catch (error) {
    return errorResponse(error);
  }
}
