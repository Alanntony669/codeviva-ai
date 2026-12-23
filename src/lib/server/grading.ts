import type { Evaluation, Report, StoredSession } from "@/types";
import { AppError } from "./errors";

const mean = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) / values.length);
export function buildReport(session: StoredSession, result: Evaluation): Report {
  const invalid = () =>
    new AppError(502, "The evaluation was incomplete. Please retry.", "INCOMPLETE_FEEDBACK");
  if (result.feedback.length !== session.questions.length) throw invalid();
  const groups = new Map<string, number[]>();
  const feedback = session.questions.map((question, index) => {
    const row = result.feedback.find((f) => f.questionId === question.id);
    if (!row || row.score < 0 || row.score > 100 || !Number.isInteger(row.score)) throw invalid();
    const answered = Boolean(session.answers[index]?.text.trim());
    const score = answered ? row.score : 0;
    const scores = groups.get(question.focusArea) ?? [];
    scores.push(score);
    groups.set(question.focusArea, scores);
    return answered
      ? row
      : {
          ...row,
          score,
          strengths: [],
          missed: row.missed.length
            ? row.missed
            : ["No answer was submitted. Review the model answer and try again."],
        };
  });
  return {
    score: mean(feedback.map((r) => r.score)),
    feedback,
    categories: Array.from(groups, ([category, scores]) => ({ category, score: mean(scores) })).sort(
      (a, b) => a.score - b.score,
    ),
  };
}
