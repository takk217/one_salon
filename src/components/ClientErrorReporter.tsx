"use client";
import { useEffect } from "react";

/** 画面で起きたエラーをサーバーに送ります（夜のまとめに入ります）。1回開くごとに5件まで。 */
export default function ClientErrorReporter({ version }: { version: string }) {
  useEffect(() => {
    let sent = 0;
    const seen = new Set<string>();
    const report = (kind: string, message: string, stack?: string) => {
      if (sent >= 5 || !message) return;
      if (/ResizeObserver loop|Script error\.?$|Load failed|Failed to fetch|NetworkError/i.test(message)) return;
      const key = `${kind}:${message}`;
      if (seen.has(key)) return;
      seen.add(key);
      sent++;
      try {
        void fetch("/api/client-errors", {
          method: "POST",
          credentials: "same-origin",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind, message, stack, page: location.pathname + location.hash, ua: navigator.userAgent, version })
        }).catch(() => {});
      } catch { /* 送れなくてもよい */ }
    };
    const onError = (e: ErrorEvent) => {
      const file = e.filename || "";
      if (file && !file.startsWith(location.origin)) return; // 拡張機能などのエラーは送らない
      report("js_error", e.message, e.error?.stack || `${file}:${e.lineno}:${e.colno}`);
    };
    const onReject = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      // app.js が投げる { code: "..." } は、画面で案内済みのものなので送らない
      if (r && typeof r === "object" && !(r instanceof Error) && "code" in r) return;
      if (r instanceof Error) report("unhandled", r.message, r.stack);
      else if (typeof r === "string") report("unhandled", r);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onReject);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onReject);
    };
  }, [version]);
  return null;
}
