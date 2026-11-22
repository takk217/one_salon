import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb } from "./db";
import { HttpError } from "./http";
import { operatorEmail } from "./config";

/**
 * メールでのログイン。
 * - メールには「6桁のコード」と「ログイン用のリンク」の両方を載せます。
 * - iPhoneのホーム画面から開いたPWAは、Safariとログイン状態（Cookie）を共有しません。
 *   メールのリンクを押すとSafariのほうでログインしてしまうので、PWAではコードを入力してもらいます。
 */

export const SESSION_COOKIE = "salon_session";
const SESSION_DAYS = 90;
const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;

export type Role = "owner" | "staff";
export type SessionUser = { id: string; email: string; name: string; role: Role; salonId: string; salonName: string; isOperator: boolean };

export const newId = (bytes = 16) => crypto.randomBytes(bytes).toString("base64url");
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const now = () => Date.now();

export function normalizeEmail(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (s.length < 3 || s.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s;
}

function userCount(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
}

/**
 * このメールアドレスにコードを送ってよいか。
 * - 登録済みの人
 * - 運営者（OPERATOR_EMAIL）。初めてのときは、運営者用（テスト用）のお店が作られます
 * - OPERATOR_EMAIL が空で、まだ誰もいないときの最初の1人（OWNER_EMAIL があればその人だけ）
 * 新しいお店は、運営画面（/ops）の「お店を追加」で作ります。
 */
export function canRequestLogin(email: string): boolean {
  const db = getDb();
  if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) return true;
  const op = operatorEmail();
  if (op) return op === email;
  if (userCount() > 0) return false;
  const owner = normalizeEmail(process.env.OWNER_EMAIL || "");
  return !owner || owner === email;
}

export function createLoginCode(email: string) {
  const db = getDb();
  const t = now();
  const recent = db
    .prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM login_codes WHERE email = ? AND created_at > ?")
    .get(email, t - 60 * 60 * 1000) as { n: number; last: number | null };
  if (recent.last && t - recent.last < 30 * 1000) throw new HttpError(429, "too_many", "少し待ってから、もう一度送ってください。");
  if (recent.n >= 8) throw new HttpError(429, "too_many", "送信の回数が多すぎます。1時間ほどおいてから試してください。");
  const id = newId();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const linkToken = newId(32);
  db.prepare("UPDATE login_codes SET used_at = ? WHERE email = ? AND used_at IS NULL").run(t, email);
  db.prepare(
    "INSERT INTO login_codes (id, email, code_hash, link_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id, email, sha256(`${id}:${code}`), sha256(linkToken), t + CODE_MINUTES * 60 * 1000, t);
  db.prepare("DELETE FROM login_codes WHERE expires_at < ?").run(t - 24 * 60 * 60 * 1000);
  return { code, linkToken, minutes: CODE_MINUTES };
}

type CodeRow = { id: string; email: string; code_hash: string; attempts: number; expires_at: number };

export function verifyCode(email: string, code: string): string {
  const db = getDb();
  const row = db
    .prepare("SELECT id, email, code_hash, attempts, expires_at FROM login_codes WHERE email = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1")
    .get(email) as CodeRow | undefined;
  if (!row || row.expires_at < now()) throw new HttpError(400, "expired", "コードの有効期限が切れています。もう一度コードを送ってください。");
  const ok = /^\d{6}$/.test(code) && crypto.timingSafeEqual(Buffer.from(sha256(`${row.id}:${code}`)), Buffer.from(row.code_hash));
  if (!ok) {
    const attempts = row.attempts + 1;
    db.prepare("UPDATE login_codes SET attempts = ?, used_at = CASE WHEN ? >= ? THEN ? ELSE NULL END WHERE id = ?").run(attempts, attempts, MAX_ATTEMPTS, now(), row.id);
    if (attempts >= MAX_ATTEMPTS) throw new HttpError(400, "locked", "コードを何度も間違えたため、無効にしました。もう一度コードを送ってください。");
    throw new HttpError(400, "wrong_code", "コードが違います。メールの6桁の数字を確かめてください。");
  }
  db.prepare("UPDATE login_codes SET used_at = ? WHERE id = ?").run(now(), row.id);
  return loginAs(email);
}

export function verifyLink(token: string): string {
  const db = getDb();
  const row = db
    .prepare("SELECT id, email, expires_at FROM login_codes WHERE link_hash = ? AND used_at IS NULL")
    .get(sha256(token)) as { id: string; email: string; expires_at: number } | undefined;
  if (!row || row.expires_at < now()) throw new HttpError(400, "expired");
  db.prepare("UPDATE login_codes SET used_at = ? WHERE id = ?").run(now(), row.id);
  return loginAs(row.email);
}

/** ユーザーを確定してセッションを作り、Cookie に入れる値を返します。最初の1人はオーナーとして店を作ります。 */
function loginAs(email: string): string {
  const db = getDb();
  let user = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  if (!user) {
    if (!canRequestLogin(email)) throw new HttpError(403, "not_member", "このメールアドレスは登録されていません。オーナーに招待してもらってください。");
    const salonId = newId(12);
    const userId = newId(12);
    db.transaction(() => {
      db.prepare("INSERT INTO salons (id, name, created_at) VALUES (?, '', ?)").run(salonId, now());
      db.prepare("INSERT INTO users (id, salon_id, email, role, created_at) VALUES (?, ?, ?, 'owner', ?)").run(userId, salonId, email, now());
    })();
    user = { id: userId };
  }
  db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now(), user.id);
  const token = newId(32);
  db.prepare("INSERT INTO sessions (id_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(
    sha256(token), user.id, now() + SESSION_DAYS * 24 * 60 * 60 * 1000, now()
  );
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
  return token;
}

export const sessionCookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: SESSION_DAYS * 24 * 60 * 60
});

export function deleteSession(token: string | undefined) {
  if (token) getDb().prepare("DELETE FROM sessions WHERE id_hash = ?").run(sha256(token));
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = getDb()
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.salon_id AS salonId, s.name AS salonName
         FROM sessions x JOIN users u ON u.id = x.user_id JOIN salons s ON s.id = u.salon_id
        WHERE x.id_hash = ? AND x.expires_at > ?`
    )
    .get(sha256(token), now()) as Omit<SessionUser, "isOperator"> | undefined;
  if (!row) return null;
  return { ...row, isOperator: !!operatorEmail() && row.email === operatorEmail() };
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw new HttpError(401, "session_expired", "ログインが切れました。もう一度ログインしてください。");
  return u;
}

/** 運営者だけ。ほかの人には「ない」ことにします（運営画面があることも見せない）。 */
export async function requireOperator(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u || !u.isOperator) throw new HttpError(404, "not_found");
  return u;
}

/** お店とオーナーを作ります（運営画面の「お店を追加」）。 */
export function createSalonWithOwner(name: string, email: string) {
  const db = getDb();
  if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) {
    throw new HttpError(409, "exists", "このメールアドレスは、すでにどこかのお店に登録されています。");
  }
  const salonId = newId(12);
  const userId = newId(12);
  db.transaction(() => {
    db.prepare("INSERT INTO salons (id, name, created_at) VALUES (?, ?, ?)").run(salonId, name, now());
    db.prepare("INSERT INTO users (id, salon_id, email, role, created_at) VALUES (?, ?, ?, 'owner', ?)").run(userId, salonId, email, now());
  })();
  return { salonId, userId };
}

export async function requireOwner(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "owner") throw new HttpError(403, "forbidden", "この操作はオーナーだけができます。");
  return u;
}
