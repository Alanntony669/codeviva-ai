import { z } from "zod";
import type { EvaluateRequest, Report } from "@/types";
import { AppError, errorResponse, limit, readJson } from "@/lib/server/errors";
import { getSession, saveSession } from "@/lib/server/store";
import { sampleEvaluation } from "@/lib/server/sample";
import { localEvaluation } from "@/lib/server/local";
import { evaluateWithGemini } from "@/lib/server/gemini";
import { buildReport } from "@/lib/server/grading";

export const maxDuration = 120;
const respond = (report: Report) =>
  Response.json(report, { headers: { "Cache-Control": "private, no-store" } });
export async function POST(request: Request) {
  try {
    limit(request, "evaluate", 12);
    const parsed = z.strictObject({ sessionId: z.uuid() }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, "A valid session ID is required.");
    const { sessionId }: EvaluateRequest = parsed.data;
    const session = await getSession(sessionId);
    if (session.report) return respond(session.report);
    if (session.answers.length !== session.questionCount)
      throw new AppError(409, "Finish the remaining questions before requesting your report.");
    const evaluation = session.sample
      ? sampleEvaluation(session.questions, session.answers)
      : session.local
        ? localEvaluation(session.questions, session.answers)
        : await evaluateWithGemini(session);
    const report = buildReport(session, evaluation);
    try {
      await saveSession({ ...session, report });
    } catch (error) {
      if (error instanceof AppError && error.status === 409) {
        const current = await getSession(sessionId);
        if (current.report) return respond(current.report);
      }
      throw error;
    }
    return respond(report);
  } catch (error) {
    return errorResponse(error);
  }
}
