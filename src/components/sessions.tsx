import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GitHub } from "./marks";
import { reportLink } from "./workspace";
import type { SessionSummary } from "@/types";
import s from "@/app/dashboard.module.css";

export function SessionRows({ sessions }: { sessions: SessionSummary[] }) {
  return (
    <div className={s.rows}>
      {sessions.map((item) => (
        <Link className={s.row} href={reportLink(item)} key={item.id}>
          <div className={s.git}>
            <GitHub size={18} />
          </div>
          <div className={s.info}>
            <b>{item.repo}</b>
            <small>
              {item.difficulty} · {item.questionCount} questions
            </small>
          </div>
          <time dateTime={item.createdAt}>
            {new Date(item.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
          </time>
          <strong
            data-tone={
              item.score === null
                ? "active"
                : item.score >= 75
                  ? "high"
                  : item.score >= 50
                    ? "mid"
                    : "low"
            }
          >
            {item.score === null ? "Resume" : item.score + "%"}
          </strong>
          <ChevronRight size={15} />
        </Link>
      ))}
    </div>
  );
}
