import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { jstParts, logEvent } from "./events";
import { kvSet } from "./kv";

/**
 * 毎日のバックアップ。SQLiteの機能で、動かしたまま安全にコピーします。
 * 置き場所は BACKUP_DIR（未設定なら DATABASE_PATH と同じフォルダの backups）。BACKUP_KEEP 個（14）残します。
 * サーバーが壊れたときに備えて、deploy/backup-sync.sh で別の場所（S3など）にも送ってください。
 */

export type BackupInfo = { at: number; file: string; bytes: number; ok: boolean; error?: string };

export function backupDir() {
  if (process.env.BACKUP_DIR) return path.resolve(/*turbopackIgnore: true*/ process.env.BACKUP_DIR);
  const dbFile = path.resolve(/*turbopackIgnore: true*/ process.env.DATABASE_PATH || "./data/salon.db");
  return path.join(path.dirname(dbFile), "backups");
}

export async function runBackup(): Promise<BackupInfo> {
  const dir = backupDir();
  const { date, time } = jstParts();
  const file = path.join(dir, `salon-${date.replace(/-/g, "")}-${time.replace(":", "")}.db`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    await getDb().backup(file);
    const bytes = fs.statSync(file).size;
    prune(dir, Math.max(1, Number(process.env.BACKUP_KEEP || 14)));
    const info: BackupInfo = { at: Date.now(), file: path.basename(file), bytes, ok: true };
    kvSet("backup_last", info);
    logEvent({ level: "info", source: "system", code: "backup_ok", message: `${info.file}（${(bytes / 1024 / 1024).toFixed(1)}MB）` });
    return info;
  } catch (e) {
    const info: BackupInfo = { at: Date.now(), file: path.basename(file), bytes: 0, ok: false, error: String((e as Error)?.message || e) };
    kvSet("backup_last", info);
    logEvent({ level: "error", source: "system", code: "backup_failed", message: info.error });
    return info;
  }
}

function prune(dir: string, keep: number) {
  const files = fs
    .readdirSync(dir)
    .filter(f => /^salon-\d{8}-\d{4}\.db$/.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(keep)) {
    try {
      fs.unlinkSync(path.join(dir, f));
    } catch {
      /* 消せなくても続ける */
    }
  }
}

/** 古い記録の片付け（記録は90日、期限切れのログインコードとセッション）。 */
export function cleanup() {
  const db = getDb();
  const t = Date.now();
  db.prepare("DELETE FROM events WHERE at < ?").run(t - 90 * 24 * 60 * 60 * 1000);
  db.prepare("DELETE FROM login_codes WHERE expires_at < ?").run(t - 24 * 60 * 60 * 1000);
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(t);
}
