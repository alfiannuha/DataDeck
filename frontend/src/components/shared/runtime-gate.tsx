"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { initRuntime } from "@/lib/runtime";

/**
 * Blocks the app until the runtime API base URL is resolved. On the Web/PWA this
 * completes synchronously on the first effect (no visible change). On desktop it
 * waits for the Tauri shell to report the sidecar's dynamic port, so no request
 * is ever sent to an unready endpoint. A startup failure is shown explicitly
 * rather than left as blank UI.
 */
export function RuntimeGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"pending" | "ready" | "error">("pending");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    initRuntime()
      .then(() => {
        if (!cancelled) setState("ready");
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setMessage(cause instanceof Error ? cause.message : "Failed to start");
        setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === "ready") return <>{children}</>;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-dvh w-full flex-col items-center justify-center gap-3 bg-background text-foreground"
    >
      {state === "pending" ? (
        <>
          <Loader2 size={22} className="animate-spin text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Starting DataDeck…</p>
        </>
      ) : (
        <>
          <p className="text-sm font-medium text-destructive">DataDeck could not start</p>
          <p className="max-w-sm text-center text-xs text-muted-foreground">{message}</p>
        </>
      )}
    </div>
  );
}
