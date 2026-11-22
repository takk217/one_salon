import { newId, normalizeEmail, requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handle, HttpError, json, originOf, readJson } from "@/lib/http";
import { sendMail } from "@/lib/mail";

export const GET = handle(async () => {
  const u = await requireOwner();
  const users = getDb()
    .prepare("SELECT id, email, name, role, created_at AS createdAt, last_login_at AS lastLoginAt FROM users WHERE salon_id = ? ORDER BY created_at")
    .all(u.salonId);
  return json({ users, me: u.id });
});

export const POST = handle(async (req: Request) => {
  const u = await requireOwner();
  const body = await readJson(req, 4096);
  const email = normalizeEmail(body.email);
  const role = body.role === "owner" ? "owner" : "staff";
  if (!email) throw new HttpError(400, "bad_email", "メールアドレスの形を確かめてください。");
  const db = getDb();
  if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) throw new HttpError(409, "exists", "このメールアドレスは、すでに登録されています。");
  db.prepare("INSERT INTO users (id, salon_id, email, role, created_at) VALUES (?, ?, ?, ?, ?)").run(newId(12), u.salonId, email, role, Date.now());
  const url = `${originOf(req)}/login`;
  const shop = u.salonName || "サロン";
  const text = [
    `${shop}の「サロン投稿・カルテ帳」に招待されました。`,
    "",
    "下のページを開いて、このメールアドレスでログインしてください。",
    url,
    "",
    "スマホでは、開いたあとにホーム画面に追加すると、アプリのように使えます。"
  ].join("\n");
  let sent = false;
  try {
    sent = await sendMail(email, `${shop}のカルテ帳に招待されました`, text);
  } catch (e) {
    console.error(e);
  }
  return json({ ok: true, sent, inviteText: sent ? undefined : text });
});
