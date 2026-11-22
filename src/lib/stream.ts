/** 1行1つのJSONで少しずつ返すレスポンス（AIの文章を、できたところから画面に出すため）。 */
export function ndjson(run: (send: (o: unknown) => void, signal: AbortSignal) => Promise<void>, outer?: AbortSignal) {
  const ctl = new AbortController();
  if (outer) outer.addEventListener("abort", () => ctl.abort(), { once: true });
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      const send = (o: unknown) => {
        try {
          c.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        } catch {
          /* 閉じたあと */
        }
      };
      try {
        await run(send, ctl.signal);
      } finally {
        try {
          c.close();
        } catch {
          /* 閉じたあと */
        }
      }
    },
    cancel() {
      ctl.abort();
    }
  });
  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" }
  });
}
