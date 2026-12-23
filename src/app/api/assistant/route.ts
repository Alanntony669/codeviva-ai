import { z } from "zod";
import { settings } from "@/lib/server/settings";
import type { AssistantRequest, AssistantResponse, Session } from "@/types";
import { AppError, errorResponse, limit, readJson } from "@/lib/server/errors";
import { getSession, publicSession } from "@/lib/server/store";
import { sampleHint } from "@/lib/server/sample";
import { localHint } from "@/lib/server/local";
import { chatWithGemini } from "@/lib/server/gemini";

export const maxDuration = 100;
const schema = z.object({
  sessionId: z.uuid().optional(),
  questionId: z.string().max(100).optional(),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(3000) }))
    .min(1)
    .max(10),
});

function guide(input: string, session?: Session, id?: string) {
  const question = session?.questions[session.answers.length];
  if (/mic|voice|speak|dictat/i.test(input))
    return "Use the microphone beside your answer field, allow browser access, then speak. Check the transcript before you submit. If speech recognition is unavailable, you can always type.";
  if (/time|long|minute|second/i.test(input))
    return "College Viva gives you 90 seconds per question, Junior gives you 2 minutes, and Senior gives you 3. The timer keeps running while we chat. Your current draft is submitted when it runs out.";
  if (session?.report) {
    const worst = [...session.report.feedback].sort((a, b) => a.score - b.score)[0];
    if (/score|points|grad/i.test(input)) {
      const scores = session.report.feedback.map((item) => item.score);
      return (
        "You scored " +
        session.report.score +
        "/100. Your question scores were " +
        scores.join(", ") +
        ". The overall score is their rounded average, with skips counted as zero. " +
        (session.sample || session.local ? "Local keyword scoring is approximate." : "")
      );
    }
    const review =
      (/what should i review|weakest|priority|focus on/i.test(input)
        ? null
        : session.report.feedback.find((f) => f.questionId === id)) ?? worst;
    const q = session.questions.find((q) => q.id === review.questionId)!;
    return (
      q.focusArea +
      " · " +
      q.targetFile +
      "\n\n" +
      (review.missed[0] || "Try explaining this without looking at your notes.") +
      "\n\n" +
      review.idealAnswer
    );
  }
  if (/architecture|project|stack/i.test(input) && session) return session.projectSummary.architecture;
  if (question && session?.sample) return sampleHint(question);
  if (question && session?.local) return localHint(question);
  if (/level|difficult|college|junior|senior/i.test(input))
    return "Choose College Viva to trace functions and explain concepts. Junior focuses on implementation, testing and error handling. Try Senior to defend design choices under load.";
  if (/score|grad|report|cheat|feedback|review/i.test(input))
    return "Each question earns up to 100 points. The readiness score averages all questions, including skips. Your report includes category scores, model answers, and a downloadable Markdown cheat sheet. The sample uses a local keyword checklist.";
  if (/gemini|api key|key|setup|configure/i.test(input))
    return "For live AI, put GEMINI_API_KEY in .env.local on the server and restart Next.js. Keep keys out of this chat. The built-in sample works without any keys.";
  if (/repo|github|private|url|sample|start/i.test(input))
    return "Paste the public GitHub URL for the project root, without a branch or file path. Select a level and question count, then choose Analyze repository. Try the sample to practice with a TypeScript task manager without any setup.";
  return "I’m in guide mode. I can help with choosing a difficulty, adding a GitHub repo, using the mic, timing and scores. During the sample viva I can give a hint for each question. Add a Gemini key on the server for open-ended tutoring.";
}

export async function POST(request: Request) {
  try {
    limit(request, "assistant", 30);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user")
      throw new AppError(400, "Please send a short question for Viva.");
    const { messages, sessionId, questionId }: AssistantRequest = parsed.data;
    const session = sessionId ? publicSession(await getSession(sessionId)) : undefined;
    const weakest = session?.report?.feedback.toSorted((a, b) => a.score - b.score)[0];
    const q = session?.report
      ? (session.questions.find((q) => q.id === questionId) ??
        session.questions.find((q) => q.id === weakest?.questionId))
      : session?.questions[session.answers.length];
    const context = session
      ? {
          projectSummary: session.projectSummary,
          question: q,
          feedback: session.report?.feedback.find((f) => f.questionId === q?.id),
          score: session.report?.score,
          categories: session.report?.categories,
          submittedAnswer: session.report
            ? session.answers.find((a) => a.questionId === q?.id)?.text
            : undefined,
        }
      : undefined;
    const answer: AssistantResponse = settings().geminiKey
      ? { text: await chatWithGemini(messages, context), mode: "gemini" }
      : { text: guide(messages.at(-1)!.text, session, questionId), mode: "guide" };
    return Response.json(answer, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
