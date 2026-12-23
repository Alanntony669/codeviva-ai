import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Workspace } from "@/components/workspace";
import { AssistantProvider } from "@/components/assistant";
import { localSetup, settings } from "@/lib/server/settings";
import { localHost } from "@/lib/server/local-account";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeViva AI · Technical interview simulator",
  description:
    "Practice a timed interview on your GitHub code and study your personalized readiness report.",
};
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const showSetup = localSetup() && localHost((await headers()).get("host"));
  return (
    <html lang="en" className={GeistSans.variable + " " + GeistMono.variable}>
      <body>
        <AssistantProvider aiEnabled={!!settings().geminiKey}>
          <Workspace showSetup={showSetup}>{children}</Workspace>
        </AssistantProvider>
      </body>
    </html>
  );
}
