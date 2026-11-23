import { requireOperator } from "@/lib/auth";
import { getAnnouncement } from "@/lib/announcement";
import { APP_VERSION } from "@/lib/config";
import { getDb } from "@/lib/db";
import { configChecks } from "@/lib/digest";
import { jstParts } from "@/lib/events";
import { handle, json } from "@/lib/http";
import { kvGet } from "@/lib/kv";

/** 運営画面のデータをまとめて返します（運営者だけ）。 */
export const GET = handle(async () => {
  await requireOperator();
  const db = getDb();
  const day = jstParts().date;
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000 + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const salons = db
    .prepare(
      `SELECT s.id, s.name, s.created_at AS createdAt,
              (SELECT GROUP_CONCAT(u.email, ' ') FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.salon_id = s.id AND m.role = 'owner') AS owners,
              (SELECT COUNT(*) FROM memberships WHERE salon_id = s.id) AS members,
              (SELECT COUNT(*) FROM docs WHERE salon_id = s.id AND kind = 'customer') AS customers,
              (SELECT MAX(u.last_login_at) FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.salon_id = s.id) AS lastLoginAt,
              (SELECT COALESCE(SUM(a.count), 0) FROM ai_usage a JOIN users u ON u.id = a.user_id WHERE u.salon_id = s.id AND a.day >= ?) AS ai30,
              (SELECT COUNT(*) FROM inquiries WHERE salon_id = s.id AND status = 'open') AS openInquiries
         FROM salons s ORDER BY s.created_at`
    )
    .all(since30);
  const inquiries = db
    .prepare(
      `SELECT id, salon_name AS salonName, email, category, body, page, help_log AS helpLog, client, status, reply,
              replied_at AS repliedAt, ai_priority AS aiPriority, ai_summary AS aiSummary, ai_reply AS aiReply, created_at AS createdAt
         FROM inquiries ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 100`
    )
    .all();
  const events = db
    .prepare("SELECT id, at, level, source, code, message, detail, path FROM events WHERE level IN ('warn', 'error') OR code IN ('started', 'backup_ok') ORDER BY at DESC LIMIT 80")
    .all();
  const one = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(...a) as { n: number }).n;
  return json({
    version: APP_VERSION,
    uptimeSec: Math.round(process.uptime()),
    stats: {
      salons: one("SELECT COUNT(*) AS n FROM salons"),
      users: one("SELECT COUNT(*) AS n FROM users"),
      openInquiries: one("SELECT COUNT(*) AS n FROM inquiries WHERE status = 'open'"),
      errors24h: one("SELECT COUNT(*) AS n FROM events WHERE level = 'error' AND at > ?", Date.now() - 24 * 60 * 60 * 1000),
      aiToday: one("SELECT COALESCE(SUM(count), 0) AS n FROM ai_usage WHERE day = ?", day)
    },
    salons,
    inquiries,
    events,
    announcement: getAnnouncement(),
    digestLast: kvGet<{ at: number; subject: string; sent: boolean }>("digest_last"),
    backupLast: kvGet("backup_last"),
    schedule: { digest: process.env.DIGEST_TIME || "19:00", backup: process.env.BACKUP_TIME || "03:00" },
    checks: configChecks()
  });
});
