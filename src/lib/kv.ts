import { getDb } from "./db";

/** ちょっとした設定値や「最後に○○した時刻」を入れておく場所。 */

export function kvGet<T = unknown>(key: string): T | null {
  const row = getDb().prepare("SELECT value FROM kv WHERE key = ?").get(key) as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export function kvSet(key: string, value: unknown) {
  getDb()
    .prepare("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(key, JSON.stringify(value), Date.now());
}

export function kvDelete(key: string) {
  getDb().prepare("DELETE FROM kv WHERE key = ?").run(key);
}

/**
 * 前回から minIntervalMs 以上たっていれば true を返して時刻を記録します（メールの送りすぎ防止など）。
 * 同じ瞬間に2回呼ばれても、片方だけが true になります。
 */
export function kvThrottle(key: string, minIntervalMs: number): boolean {
  const db = getDb();
  return db.transaction(() => {
    const last = kvGet<number>(key);
    const t = Date.now();
    if (last && t - last < minIntervalMs) return false;
    kvSet(key, t);
    return true;
  }).immediate();
}
