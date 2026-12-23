import type { HistoryResponse } from "@/types";
import { errorResponse } from "@/lib/server/errors";
import { listSessions } from "@/lib/server/store";

export async function GET() {
  try {
    const history: HistoryResponse = { sessions: await listSessions() };
    return Response.json(history, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
