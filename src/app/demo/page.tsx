"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { Brand } from "@/components/workspace";
import s from "@/components/account.module.css";
export default function Demo() {
  const started = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api("/api/demo", {})
      .then(() => window.location.replace("/"))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  return (
    <main className={s.auth}>
      <div className={s.authPanel}>
        <Brand />
        {error ? (
          <>
            <p className="ui-error" role="alert">
              {error}
            </p>
            <Link className="ui-btn" href="/">
              Back to dashboard
            </Link>
          </>
        ) : (
          <div role="status" className="mt-6 flex gap-3 items-center justify-center text-sm">
            <LoaderCircle className="text-lime animate-spin" size={17} />
            Opening demo workspace…
          </div>
        )}
      </div>
    </main>
  );
}
