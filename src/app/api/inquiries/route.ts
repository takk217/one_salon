import { newId, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { notifyOperator, jst } from "@/lib/events";
import { appUrl } from "@/lib/config";
import { handle, HttpError, json, readJson } from "@/lib/http";
import { sendMail } from "@/lib/mail";
import { categoryLabel, INQUIRY_CATEGORIES, REPLY_BY } from "@/lib/support-policy";

/**
 * 問い合わせ。
 * GET  → 自分が送った問い合わせ（新しい順に20件）
 * POST { category, body, page?, helpLog?: [{ role, text }], client?: {...} }
 * 「使えない（急ぎ）」だけは、すぐ運営者にメールします。ほかは夜のまとめで届きます。
 */
const PER_DAY = 10;
const MAX_BODY = 4000;

export const GET = handle(async () => {
  const u = await requireUser();
  const rows = getDb()
    .prepare(
      `SELECT id, category, body, status, reply, created_at AS createdAt, replied_at AS repliedAt
         FROM inquiries WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
    )
    .all(u.id);
  return json({ inquiries: rows, replyBy: REPLY_BY });
});

export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  const b = await readJson(req, 64 * 1024);
  const category = String(b.category ?? "");
  if (!INQUIRY_CATEGORIES.some(c => c.id === category)) throw new HttpError(400, "bad_category", "種類を選んでください。");
  const body = String(b.body ?? "").trim();
  if (body.length < 5) throw new HttpError(400, "too_short", "内容をもう少しくわしく書いてください。");
  if (body.length > MAX_BODY) throw new HttpError(413, "too_large", `内容は${MAX_BODY}文字までにしてください。`);
  const db = getDb();
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const n = (db.prepare("SELECT COUNT(*) AS n FROM inquiries WHERE user_id = ? AND created_at > ?").get(u.id, since) as { n: number }).n;
  if (n >= PER_DAY) throw new HttpError(429, "too_many", "今日はこれ以上送れません。明日また送ってください。");

  const helpLog = Array.isArray(b.helpLog)
    ? (b.helpLog as { role?: string; text?: string }[])
        .filter(t => (t?.role === "user" || t?.role === "assistant") && typeof t.text === "string")
        .slice(-8)
        .map(t => `${t.role === "user" ? "質問" : "AI"}：${String(t.text).slice(0, 1500)}`)
        .join("\n\n")
    : "";
  const c = (b.client && typeof b.client === "object" ? b.client : {}) as Record<string, unknown>;
  const client = JSON.stringify({
    ua: String(c.ua ?? "").slice(0, 300),
    standalone: !!c.standalone,
    version: String(c.version ?? "").slice(0, 20),
    screen: String(c.screen ?? "").slice(0, 20)
  });
  const id = newId(9);
  const t = Date.now();
  db.prepare(
    `INSERT INTO inquiries (id, salon_id, user_id, email, salon_name, category, body, page, help_log, client, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, u.salonId, u.id, u.email, u.salonName || "", category, body, String(b.page ?? "").slice(0, 40), helpLog || null, client, t);

  const label = categoryLabel(category);
  try {
    await sendMail(
      u.email,
      "【カルテ帳】お問い合わせを受け付けました",
      [
        "お問い合わせを受け付けました。",
        `${REPLY_BY}に、このメールアドレスへお返事します。`,
        "",
        `種類：${label}`,
        `受付：${jst(t)}`,
        "",
        "―― 送っていただいた内容 ――",
        body
      ].join("\n")
    );
  } catch (e) {
    console.error("[受付メール]", e);
  }
  if (category === "down") {
    void notifyOperator(
      `urgent:${id}`,
      0,
      `【カルテ帳】急ぎの問い合わせ：${u.salonName || "お店"}`,
      [
        `${u.salonName || "（店名未設定）"}（${u.email}）から「${label}」が届きました。`,
        "",
        body,
        "",
        `受付：${jst(t)}`,
        appUrl() ? `運営画面：${appUrl()}/ops#q-${id}` : ""
      ].filter(Boolean).join("\n")
    );
  }
  return json({ ok: true, id, replyBy: REPLY_BY });
});
