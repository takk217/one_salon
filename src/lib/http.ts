import { NextResponse } from "next/server";
import { logEvent } from "./events";

/** API が返すエラー。code は画面側の分岐に、userMessage はそのまま画面に出す文に使います。 */
export class HttpError extends Error {
  constructor(public status: number, public code: string, public userMessage?: string) {
    super(code);
  }
}

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { "Cache-Control": "no-store", ...(init?.headers || {}) } });
}

export function errorResponse(e: unknown, path?: string) {
  if (e instanceof HttpError) {
    return json({ code: e.code, userMessage: e.userMessage }, { status: e.status });
  }
  console.error(e);
  const err = e as { message?: string; stack?: string };
  logEvent({ level: "error", source: "server", code: "server_error", message: err?.message || String(e), detail: err?.stack, path });
  return json({ code: "server_error", userMessage: "サーバーでエラーが起きました。少し時間をおいて、もう一度試してください。" }, { status: 500 });
}

/** ルートハンドラーを包んで、HttpError をレスポンスに変えます。 */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (e) {
      const req = args[0];
      let path: string | undefined;
      if (req instanceof Request) {
        try {
          path = `${req.method} ${new URL(req.url).pathname}`;
        } catch {
          /* URLが読めなくても続ける */
        }
      }
      return errorResponse(e, path);
    }
  };
}

/**
 * JSON の本文を読みます。書き込み系は Content-Type: application/json を必須にして、
 * ほかのサイトのフォームから送らせない（CSRF対策）ようにしています。
 */
export async function readJson(req: Request, maxBytes = 512 * 1024): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") || "";
  if (!type.toLowerCase().startsWith("application/json")) throw new HttpError(415, "bad_request");
  const len = Number(req.headers.get("content-length") || 0);
  if (len > maxBytes) throw new HttpError(413, "too_large", "データが大きすぎます。");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new HttpError(413, "too_large", "データが大きすぎます。");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "bad_request");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "bad_request");
  return body as Record<string, unknown>;
}

export function isHttps(req: Request) {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return new URL(req.url).protocol === "https:";
}

export function originOf(req: Request) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return new URL(req.url).origin;
  return `${isHttps(req) ? "https" : "http"}://${host.split(",")[0].trim()}`;
}
