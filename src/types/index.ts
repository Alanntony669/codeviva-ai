export const difficulties = [
  "College Viva",
  "Junior Dev Interview",
  "Senior Architecture Deep-Dive",
] as const;
export type Difficulty = (typeof difficulties)[number];
export type QuestionCount = 5 | 10;
export interface AnalyzeRequest {
  repoUrl: string;
  difficulty: Difficulty;
  questionCount: QuestionCount;
  sample?: boolean;
}
export interface AnalyzeResponse {
  sessionId: string;
}
export interface ErrorResponse {
  error: string;
  code: string;
}
export interface ProjectSummary {
  purpose: string;
  techStack: string[];
  architecture: string;
}
export interface Question {
  id: string;
  questionText: string;
  targetFile: string;
  codeSnippet: string;
  focusArea: string;
  startLine: number;
}
export interface GradedQuestion extends Question {
  expectedKeyPoints: string[];
}
export interface Analysis {
  projectSummary: ProjectSummary;
  questions: GradedQuestion[];
}
export interface Answer {
  questionId: string;
  text: string;
  timedOut: boolean;
}
export interface Feedback {
  questionId: string;
  score: number;
  strengths: string[];
  missed: string[];
  idealAnswer: string;
}
export interface Evaluation {
  feedback: Feedback[];
}
export interface CategoryScore {
  category: string;
  score: number;
}
export interface Report extends Evaluation {
  score: number;
  categories: CategoryScore[];
}
export interface Session {
  id: string;
  repo: string;
  difficulty: Difficulty;
  questionCount: QuestionCount;
  sample: boolean;
  local?: boolean;
  createdAt: string;
  secondsPerQuestion: number;
  questionStartedAt: string | null;
  projectSummary: ProjectSummary;
  questions: Question[];
  answers: Answer[];
  report: Report | null;
}
export interface StoredSession extends Session {
  questions: GradedQuestion[];
}
export type SessionSummary = Pick<
  Session,
  "id" | "repo" | "difficulty" | "questionCount" | "sample" | "createdAt"
> & { answered: number; score: number | null };
export interface HistoryResponse {
  sessions: SessionSummary[];
}
export interface EvaluateRequest {
  sessionId: string;
}
export interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
}
export interface AssistantRequest {
  messages: AssistantMessage[];
  sessionId?: string;
  questionId?: string;
}
export interface AssistantResponse {
  text: string;
  mode: "gemini" | "guide";
}
