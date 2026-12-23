import { cookies, headers } from "next/headers";
import { z } from "zod";
import type { Account, AccountResponse } from "@/lib/account";
import { AppError, errorResponse, limit, readJson } from "@/lib/server/errors";
import { applyLocalAction, localAccount, localHost } from "@/lib/server/local-account";
import { difficulties } from "@/types";
import { supabaseConfig } from "@/lib/server/settings";

export const runtime = "nodejs";

const name = z
  .string()
  .trim()
  .min(1, "Enter your name.")
  .max(80, "Use at most 80 characters for your name.");
const credentials = {
  email: z.string().trim().toLowerCase().max(254).email("Please enter a valid email address."),
  password: z
    .string()
    .min(8, "Use a password of at least 8 characters.")
    .max(128, "Use at most 128 characters for your password."),
};
const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("signup"), ...credentials, name }),
  z.strictObject({ action: z.literal("signin"), ...credentials }),
  z.strictObject({ action: z.literal("signout") }),
  z.strictObject({ action: z.literal("exitDemo") }),
  z.strictObject({
    action: z.literal("update"),
    name,
    difficulty: z.enum(difficulties),
    questionCount: z.union([z.literal(5), z.literal(10)]),
  }),
]);

function response(account: Account | null, auth?: AccountResponse["auth"]) {
  const data: AccountResponse = { account, auth };
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
const previewCookie = "codeviva-preview";
export async function GET() {
  try {
    const auth = supabaseConfig();
    if (z.uuid().safeParse((await cookies()).get(previewCookie)?.value).success) {
      return response(
        {
          id: "demo",
          mode: "demo",
          name: "Alex Morgan",
          email: "alex@example.com",
          difficulty: "College Viva",
          questionCount: 5,
        },
        auth,
      );
    }
    return response(auth ? null : await localAccount(), auth);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const host = (await headers()).get("host");
    const origin = request.headers.get("origin");
    if (origin && origin !== "http://" + host && origin !== "https://" + host) {
      throw new AppError(403, "Please update your account from CodeViva.");
    }
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new AppError(400, parsed.error.issues[0].message, "INVALID_ACCOUNT");
    const { action } = parsed.data;
    const jar = await cookies();
    if (jar.get(previewCookie)) {
      if (action === "update") throw new AppError(403, "The demo profile is read-only.", "DEMO_PROFILE");
      jar.delete(previewCookie);
      if (action === "signout") return response(null);
    }
    if (action === "exitDemo") return response(null);
    if (supabaseConfig()) {
      throw new AppError(409, "This installation uses Supabase. Refresh the page and try again.");
    }
    if (!localHost(host)) {
      throw new AppError(
        403,
        "Local accounts are available on localhost. Configure Supabase for a hosted app.",
      );
    }
    limit(request, "account-" + action, action === "signup" ? 6 : 12);
    return response(await applyLocalAction(parsed.data));
  } catch (error) {
    return errorResponse(error);
  }
}
