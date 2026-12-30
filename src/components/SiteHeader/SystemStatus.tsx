"use client";

import { useEffect, useState } from "react";
import { useModelStatus } from "@/features/recognition/landmarker";

type Db = "checking" | "ok" | "error";

/** Compact, truthful status: local database reachability + hand model readiness. */
export function SystemStatus() {
  const model = useModelStatus();
  const [db, setDb] = useState<Db>("checking");

  useEffect(() => {
    let cancelled = false;
    const check = () =>
      fetch("/api/health", { cache: "no-store" })
        .then((r) => r.json())
        .then((j: { db?: string }) => !cancelled && setDb(j.db === "ok" ? "ok" : "error"))
        .catch(() => !cancelled && setDb("error"));
    check();
    const id = window.setInterval(check, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  const modelText = { idle: "Model on demand", loading: "Model loading", ready: "Model ready", error: "Model error" }[model];
  const dbText = { checking: "Checking…", ok: "Local service ready", error: "Service offline" }[db];
  const bad = db === "error" || model === "error";
  const dot = bad ? "bg-bad" : db === "ok" ? "bg-ok" : "bg-ink-3";

  return (
    <p
      className="flex w-fit items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[0.7rem] font-medium whitespace-nowrap text-ink-2"
      title={`${dbText}. ${modelText}. All processing happens on this computer.`}
    >
      <span className={`size-2 rounded-full ${dot} ${model === "loading" || db === "checking" ? "animate-pulse-dot" : ""}`} aria-hidden="true" />
      <span className="sr-only">System status: </span>
      <span>{dbText}</span>
      <span aria-hidden="true" className="text-line-strong">
        ·
      </span>
      <span className={model === "error" ? "text-bad" : ""}>{modelText}</span>
    </p>
  );
}
