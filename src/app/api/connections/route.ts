import { checkConnections } from "@/lib/server/connections";
import { localHost } from "@/lib/server/local-account";
import { localSetup } from "@/lib/server/settings";
import { AppError, errorResponse, limit, readJson } from "@/lib/server/errors";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const host = request.headers.get("host");
    if (!localSetup() || !localHost(host)) throw new AppError(404, "Page not found.");
    const origin = request.headers.get("origin");
    if (origin !== "http://" + host && origin !== "https://" + host)
      throw new AppError(403, "Check connections from your local CodeViva app.");
    limit(request, "local-setup", 6);
    await readJson(request);
    return Response.json(await checkConnections(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
