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
/** role は「いま開いているお店」での役割です（お店ごとに違うことがあります）。 */
export type SessionUser = { id: string; email: string; name: string; role: Role; salonId: string; salonName: string; isOperator: boolean; sessionHash: string };
export type SalonLink = { id: string; name: string; role: Role };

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
      db.prepare("INSERT INTO memberships (user_id, salon_id, role, created_at) VALUES (?, ?, 'owner', ?)").run(userId, salonId, now());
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

/**
 * ログイン中の人と、いま開いているお店。
 * お店は「この端末で選んだお店」→「最後に開いたお店」→「入っているお店のどれか」の順に決めます
 * （お店から外されたあとでも、ほかのお店に入っていれば、そちらを開きます）。
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = getDb();
  const hash = sha256(token);
  const base = db
    .prepare(
      `SELECT u.id, u.email, u.name, x.salon_id AS picked, u.salon_id AS last
         FROM sessions x JOIN users u ON u.id = x.user_id
        WHERE x.id_hash = ? AND x.expires_at > ?`
    )
    .get(hash, now()) as { id: string; email: string; name: string; picked: string | null; last: string } | undefined;
  if (!base) return null;
  type M = { salonId: string; role: Role; salonName: string };
  const pick = db.prepare(
    `SELECT m.salon_id AS salonId, m.role, s.name AS salonName
       FROM memberships m JOIN salons s ON s.id = m.salon_id
      WHERE m.user_id = ? AND m.salon_id = ?`
  );
  let m = (base.picked ? (pick.get(base.id, base.picked) as M | undefined) : undefined) || (pick.get(base.id, base.last) as M | undefined);
  if (!m) {
    m = db
      .prepare(
        `SELECT m.salon_id AS salonId, m.role, s.name AS salonName
           FROM memberships m JOIN salons s ON s.id = m.salon_id
          WHERE m.user_id = ? ORDER BY m.created_at LIMIT 1`
      )
      .get(base.id) as M | undefined;
    if (!m) return null;
  }
  return {
    id: base.id, email: base.email, name: base.name, role: m.role, salonId: m.salonId, salonName: m.salonName,
    isOperator: !!operatorEmail() && base.email === operatorEmail(), sessionHash: hash
  };
}

/**
 * 画面が読み込んだお店と、いま開いているお店が同じか（別のタブでお店を切り替えたあとの書き込みを止めます）。
 * ヘッダー X-Salon-Id がないとき（古い画面など）は通します。
 */
export function assertSameSalon(req: Request, u: SessionUser) {
  const want = req.headers.get("x-salon-id");
  if (want && want !== u.salonId) throw new HttpError(409, "salon_changed", "ほかの画面でお店が切り替わりました。画面を読み込み直します。");
}

/** この人が入っているお店（入った順）。 */
export function mySalons(userId: string): SalonLink[] {
  return getDb()
    .prepare(
      `SELECT s.id, s.name, m.role FROM memberships m JOIN salons s ON s.id = m.salon_id
        WHERE m.user_id = ? ORDER BY m.created_at, s.created_at`
    )
    .all(userId) as SalonLink[];
}

/** 開くお店を切り替えます（この端末のログインと、次にほかの端末で開いたときの両方）。 */
export function switchSalon(u: SessionUser, salonId: string) {
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND salon_id = ?").get(u.id, salonId)) {
    throw new HttpError(404, "not_found", "このお店には入っていません。");
  }
  db.prepare("UPDATE sessions SET salon_id = ? WHERE id_hash = ?").run(salonId, u.sessionHash);
  db.prepare("UPDATE users SET salon_id = ? WHERE id = ?").run(salonId, u.id);
}

/** オーナーがお店を増やします。作ったお店のオーナーになり、そのお店に切り替えます。 */
export function addSalon(u: SessionUser, name: string) {
  const db = getDb();
  const owns = (db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE user_id = ? AND role = 'owner'").get(u.id) as { n: number }).n;
  if (!owns) throw new HttpError(403, "forbidden", "お店を追加できるのはオーナーだけです。");
  if (owns >= 20) throw new HttpError(413, "too_many", "お店は20店までです。");
  const salonId = newId(12);
  db.transaction(() => {
    db.prepare("INSERT INTO salons (id, name, created_at) VALUES (?, ?, ?)").run(salonId, name, now());
    db.prepare("INSERT INTO memberships (user_id, salon_id, role, created_at) VALUES (?, ?, 'owner', ?)").run(u.id, salonId, now());
  })();
  switchSalon(u, salonId);
  return salonId;
}

/**
 * お店を消します（そのお店のオーナーだけ）。カルテ・予約台帳などのデータもいっしょに消えます。
 * 自分が入っているお店が最後の1つなら消せません（ログインできなくなるため）。
 * ほかのメンバーは、ほかのお店に入っていればそちらに移り、どこにも入っていなければアカウントごと消えます。
 */
export function deleteSalon(u: SessionUser, salonId: string) {
  const db = getDb();
  const mine = db.prepare("SELECT role FROM memberships WHERE user_id = ? AND salon_id = ?").get(u.id, salonId) as { role: Role } | undefined;
  if (!mine) throw new HttpError(404, "not_found", "このお店には入っていません。");
  if (mine.role !== "owner") throw new HttpError(403, "forbidden", "お店を消せるのは、そのお店のオーナーだけです。");
  const others = db.prepare("SELECT salon_id FROM memberships WHERE user_id = ? AND salon_id <> ? ORDER BY created_at LIMIT 1").get(u.id, salonId) as { salon_id: string } | undefined;
  if (!others) throw new HttpError(400, "last_salon", "最後の1店は消せません。先にほかのお店を追加してください。");
  let removedUsers = 0;
  db.transaction(() => {
    const members = db.prepare("SELECT user_id FROM memberships WHERE salon_id = ?").all(salonId) as { user_id: string }[];
    const nextOf = db.prepare("SELECT salon_id FROM memberships WHERE user_id = ? AND salon_id <> ? ORDER BY created_at LIMIT 1");
    for (const { user_id } of members) {
      const next = nextOf.get(user_id, salonId) as { salon_id: string } | undefined;
      if (next) {
        // users.salon_id は salons を ON DELETE CASCADE で指しているので、先に付け替えます（消えないように）。
        db.prepare("UPDATE users SET salon_id = ? WHERE id = ? AND salon_id = ?").run(next.salon_id, user_id, salonId);
      } else {
        db.prepare("DELETE FROM users WHERE id = ?").run(user_id);
        removedUsers++;
      }
    }
    db.prepare("UPDATE sessions SET salon_id = NULL WHERE salon_id = ?").run(salonId);
    db.prepare("DELETE FROM salons WHERE id = ?").run(salonId);
  })();
  if (u.salonId === salonId) switchSalon(u, others.salon_id);
  return { removedUsers };
}

/** お店に人を入れます。まだいない人はアカウントを作ります。もうそのお店に入っていれば 409。 */
export function addMember(salonId: string, email: string, role: Role) {
  const db = getDb();
  const t = now();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  if (existing && db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND salon_id = ?").get(existing.id, salonId)) {
    throw new HttpError(409, "exists", "この人は、もうこのお店に入っています。");
  }
  db.transaction(() => {
    let userId = existing?.id;
    if (!userId) {
      userId = newId(12);
      db.prepare("INSERT INTO users (id, salon_id, email, role, created_at) VALUES (?, ?, ?, ?, ?)").run(userId, salonId, email, role, t);
    }
    db.prepare("INSERT INTO memberships (user_id, salon_id, role, created_at) VALUES (?, ?, ?, ?)").run(userId, salonId, role, t);
  })();
  return { existed: !!existing };
}

/** お店から外します。どのお店にも入っていない人になったら、アカウントごと消します。 */
export function removeMember(salonId: string, userId: string) {
  const db = getDb();
  db.transaction(() => {
    db.prepare("DELETE FROM memberships WHERE user_id = ? AND salon_id = ?").run(userId, salonId);
    const left = db.prepare("SELECT salon_id FROM memberships WHERE user_id = ? ORDER BY created_at LIMIT 1").get(userId) as { salon_id: string } | undefined;
    if (!left) db.prepare("DELETE FROM users WHERE id = ?").run(userId);
    else db.prepare("UPDATE users SET salon_id = ? WHERE id = ? AND salon_id = ?").run(left.salon_id, userId, salonId);
  })();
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

/** お店とオーナーを作ります（運営画面の「お店を追加」）。すでにいる人なら、その人のお店が1つ増えます。 */
export function createSalonWithOwner(name: string, email: string) {
  const db = getDb();
  const salonId = newId(12);
  db.transaction(() => {
    db.prepare("INSERT INTO salons (id, name, created_at) VALUES (?, ?, ?)").run(salonId, name, now());
    addMember(salonId, email, "owner");
  })();
  return { salonId };
}

export async function requireOwner(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "owner") throw new HttpError(403, "forbidden", "この操作はオーナーだけができます。");
  return u;
}
