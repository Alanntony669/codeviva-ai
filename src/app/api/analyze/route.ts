import { z } from "zod";
import { settings } from "@/lib/server/settings";
import { difficulties, type AnalyzeRequest, type AnalyzeResponse, type StoredSession } from "@/types";
import { AppError, errorBody, errorResponse, limit, readJson } from "@/lib/server/errors";
import { fetchSnapshot, parseRepository } from "@/lib/server/github";
import { analyzeWithGemini } from "@/lib/server/gemini";
import { localAnalysis } from "@/lib/server/local";
import { sampleAnalysis } from "@/lib/server/sample";
import { sessionCreator } from "@/lib/server/store";

export const runtime = "nodejs";
export const maxDuration = 240;
const schema = z.object({
  repoUrl: z.string().max(300),
  difficulty: z.enum(difficulties),
  questionCount: z.union([z.literal(5), z.literal(10)]),
  sample: z.boolean().optional(),
});
const seconds = {
  "College Viva": 90,
  "Junior Dev Interview": 120,
  "Senior Architecture Deep-Dive": 180,
};

export async function POST(request: Request) {
  try {
    limit(request, "analysis", 10);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new AppError(400, "Choose a public GitHub repository, a difficulty, and 5 or 10 questions.");
    const { repoUrl, difficulty, questionCount, sample = false }: AnalyzeRequest = parsed.data;
    const repo = sample ? { owner: "demo", repo: "taskflow" } : parseRepository(repoUrl);
    const local = !sample && !settings().geminiKey;
    const create = await sessionCreator();
    const analyze = async (progress: (step: number) => void): Promise<AnalyzeResponse> => {
      progress(0);
      const analysis = await (async () => {
        if (sample) {
          for (const step of [1, 2, 3]) {
            await new Promise((resolve) => setTimeout(resolve, 290));
            progress(step);
          }
          return sampleAnalysis(difficulty, questionCount);
        }
        const snapshot = await fetchSnapshot(repo, progress);
        progress(2);
        if (local) {
          const analysis = localAnalysis(snapshot, difficulty, questionCount);
          progress(3);
          return analysis;
        }
        return analyzeWithGemini(snapshot, difficulty, questionCount, progress);
      })();
      const session: StoredSession = {
        id: crypto.randomUUID(),
        repo: repo.owner + "/" + repo.repo,
        difficulty,
        questionCount,
        sample,
        local,
        createdAt: new Date().toISOString(),
        questionStartedAt: null,
        secondsPerQuestion: seconds[difficulty],
        answers: [],
        report: null,
        ...analysis,
      };
      await create(session);
      return { sessionId: session.id };
    };
    if (!request.headers.get("accept")?.includes("application/x-ndjson")) {
      return Response.json(await analyze(() => {}), {
        status: 201,
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const encoder = new TextEncoder();
    let closed = false;
    const stream = new ReadableStream({
      async start(controller) {
        function emit(payload: object) {
          if (!closed) controller.enqueue(encoder.encode(JSON.stringify(payload) + "\n"));
        }
        try {
          emit(await analyze((step) => emit({ step })));
        } catch (error) {
          emit(errorBody(error));
        } finally {
          if (!closed) controller.close();
        }
      },
      cancel() {
        closed = true;
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
