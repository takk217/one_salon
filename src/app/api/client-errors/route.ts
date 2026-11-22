import { getSessionUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { logEvent } from "@/lib/events";
import { handle, readJson } from "@/lib/http";

/** 画面（ブラウザ）で起きたエラーの記録。1人1日30件まで。夜のまとめに入ります。 */
const PER_DAY = 30;

export const POST = handle(async (req: Request) => {
  const u = await getSessionUser();
  if (!u) return new Response(null, { status: 204 });
  const body = await readJson(req, 16 * 1024);
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const n = (getDb().prepare("SELECT COUNT(*) AS n FROM events WHERE source = 'client' AND user_id = ? AND at > ?").get(u.id, since) as { n: number }).n;
  if (n >= PER_DAY) return new Response(null, { status: 204 });
  const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
  logEvent({
    level: "error",
    source: "client",
    code: str(body.kind, 30) || "js_error",
    message: str(body.message, 500),
    detail: [str(body.stack, 2500), body.ua ? `UA: ${str(body.ua, 300)}` : "", body.version ? `version: ${str(body.version, 20)}` : ""].filter(Boolean).join("\n"),
    path: str(body.page, 200),
    userId: u.id,
    salonId: u.salonId
  });
  return new Response(null, { status: 204 });
});
