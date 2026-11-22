import { getDb } from "./db";
import { kvThrottle } from "./kv";
import { sendMail } from "./mail";
import { alertByMail, appUrl, operatorEmail } from "./config";

/**
 * 起きたことの記録（エラー・再起動・バックアップなど）。夜のまとめと運営画面で使います。
 * エラーはすぐ運営者にもメールしますが、同じ種類は1時間に1通までにしています。
 */

export type Level = "info" | "warn" | "error";
export type EventIn = {
  level: Level;
  source: "server" | "client" | "ai" | "system" | "mail";
  code: string;
  message?: string;
  detail?: string;
  path?: string;
  salonId?: string | null;
  userId?: string | null;
};

const cut = (v: unknown, n: number) => (v == null ? null : String(v).slice(0, n));

export function logEvent(e: EventIn) {
  try {
    getDb()
      .prepare("INSERT INTO events (at, level, source, code, message, detail, path, salon_id, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(Date.now(), e.level, e.source, cut(e.code, 60), cut(e.message, 1000), cut(e.detail, 4000), cut(e.path, 300), e.salonId ?? null, e.userId ?? null);
  } catch (err) {
    console.error("[記録できませんでした]", err);
  }
  if (e.level === "error" && e.source !== "client") {
    void alertError(e);
  }
}

async function alertError(e: EventIn) {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  let n = 1;
  try {
    n = (getDb().prepare("SELECT COUNT(*) AS n FROM events WHERE level = 'error' AND source <> 'client' AND at > ?").get(hourAgo) as { n: number }).n;
  } catch {
    /* 数えられなくても知らせは送る */
  }
  const key = e.code === "bad_api_key" || e.code === "not_configured" ? "ai_key" : "server_error";
  const interval = key === "ai_key" ? 6 * 60 * 60 * 1000 : 60 * 60 * 1000;
  const lines = [
    "サーバーでエラーが起きました。",
    "",
    `種類：${e.code}`,
    e.message ? `内容：${e.message}` : "",
    e.path ? `場所：${e.path}` : "",
    `時刻：${jst(Date.now())}`,
    `直近1時間のエラー：${n}件`,
    "",
    key === "ai_key"
      ? "AIのAPIキーが使えない状態です。全店でAIの下書きが止まっています。Consoleでキーとクレジットの残りを確認してください。"
      : "急ぎでなければ、夜のまとめで確認すれば大丈夫です。この知らせは1時間に1通までです。",
    appUrl() ? `運営画面：${appUrl()}/ops` : ""
  ].filter(Boolean);
  await notifyOperator(`alert:${key}`, interval, `【カルテ帳】エラー：${e.code}`, lines.join("\n"));
}

/** 運営者にメールします。key ごとに minIntervalMs に1通まで。送れたら true。 */
export async function notifyOperator(key: string, minIntervalMs: number, subject: string, text: string): Promise<boolean> {
  const to = operatorEmail();
  if (!to || !alertByMail()) return false;
  try {
    if (minIntervalMs > 0 && !kvThrottle(key, minIntervalMs)) return false;
    return await sendMail(to, subject, text);
  } catch (err) {
    console.error("[運営者へのメールを送れませんでした]", err);
    return false;
  }
}

/** 日本時間の「11/22(日) 19:05」 */
export function jst(t: number, withDate = true) {
  const d = new Date(t + 9 * 60 * 60 * 1000);
  const hm = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  if (!withDate) return hm;
  const wd = "日月火水木金土"[d.getUTCDay()];
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${wd}) ${hm}`;
}

/** 日本時間の日付 "2026-11-22" と時刻 "19:05" */
export function jstParts(t = Date.now()) {
  const iso = new Date(t + 9 * 60 * 60 * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
