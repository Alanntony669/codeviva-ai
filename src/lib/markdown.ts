import type { Report, Session } from "@/types";

export type CompletedSession = Session & { report: Report };

// Treat generated prose and repository paths as text in the exported document.
function plain(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[\\`*_{}[\]()#!|~]/g, "\\$&")
    .replace(/^([+-]) /, "\\$1 ")
    .replace(/^(\d+)\. /, "$1\\. ");
}

function source(code: string, path: string) {
  // A repository can contain Markdown fences inside a string or comment.
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const language = /\.([a-z0-9]{1,16})$/i.exec(path)?.[1] ?? "";
  return [fence + language, code.trimEnd(), fence].join("\n");
}

export function vivaMarkdown(session: CompletedSession): string {
  const { report, projectSummary: project } = session;
  const blocks = [
    "# CodeViva AI · Viva cheat sheet",
    "**" + plain(session.repo) + "** · " + plain(session.difficulty) + " · " + report.score + "/100",
  ];
  if (session.sample) blocks.push("Sample session. A local keyword checklist estimates this score.");
  if (session.local)
    blocks.push(
      "Local practice. Questions use source patterns and scoring uses an approximate keyword checklist.",
    );

  blocks.push(
    "## Project overview",
    plain(project.purpose),
    "**Tech stack** · " + project.techStack.map(plain).join(", "),
    plain(project.architecture),
    "## Scores by category",
    report.categories
      .map((item) => "- " + plain(item.category) + " · " + item.score + "/100")
      .join("\n"),
    "## Practice questions",
  );
  session.questions.forEach((question, index) => {
    const feedback = report.feedback.find((row) => row.questionId === question.id);
    if (!feedback) throw new Error("Missing question feedback. Reload your report and retry.");
    blocks.push(
      "### " + (index + 1) + ". " + plain(question.focusArea) + " · " + feedback.score + "/100",
      "**" + plain(question.questionText) + "**",
      plain(question.targetFile) + " · Line " + question.startLine,
      source(question.codeSnippet, question.targetFile),
      "#### Ideal answer",
      plain(feedback.idealAnswer),
    );
    if (feedback.missed.length) {
      blocks.push("#### Review points", feedback.missed.map((point) => "- " + plain(point)).join("\n"));
    }
  });
  return blocks.join("\n\n") + "\n";
}
