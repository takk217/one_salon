import { APP_VERSION } from "./config";
import { cleanup, runBackup } from "./backup";
import { runDigest } from "./digest";
import { jstParts, logEvent } from "./events";
import { kvGet, kvSet } from "./kv";

/**
 * サーバーの中で動く時計。5分ごとに見て、時刻を過ぎていたら1日1回ずつ動かします（日本時間）。
 * - 夜のまとめ：DIGEST_TIME（19:00）。off で止める
 * - バックアップと片付け：BACKUP_TIME（03:00）。off で止める
 * サーバーが止まっていて時刻を過ぎたときは、立ち上がったあとに動きます。
 * サーバーを2台以上で動かす場合は、1台だけで SCHEDULER=1 にしてください（既定は1）。
 */

type G = typeof globalThis & { __salonScheduler?: NodeJS.Timeout };
const TICK = 5 * 60 * 1000;
let running = false;

const hhmm = (v: string | undefined, d: string) => {
  const s = String(v ?? d).trim();
  if (s === "off") return null;
  return /^\d{2}:\d{2}$/.test(s) ? s : d;
};

export function startScheduler() {
  const g = globalThis as G;
  if (g.__salonScheduler || process.env.SCHEDULER === "0") return;
  try {
    logEvent({ level: "info", source: "system", code: "started", message: `version ${APP_VERSION}` });
  } catch (e) {
    console.error("[起動の記録]", e);
  }
  setTimeout(() => void tick(), 20 * 1000);
  g.__salonScheduler = setInterval(() => void tick(), TICK);
  g.__salonScheduler.unref?.();
  console.log("[時計] 夜のまとめとバックアップの時計を動かしました");
}

export async function tick() {
  if (running) return;
  running = true;
  try {
    const { date, time } = jstParts();
    const backupAt = hhmm(process.env.BACKUP_TIME, "03:00");
    if (backupAt && time >= backupAt && kvGet<string>("backup_last_date") !== date) {
      kvSet("backup_last_date", date);
      await runBackup();
      try {
        cleanup();
      } catch (e) {
        console.error("[片付け]", e);
      }
    }
    const digestAt = hhmm(process.env.DIGEST_TIME, "19:00");
    if (digestAt && time >= digestAt && kvGet<string>("digest_last_date") !== date) {
      kvSet("digest_last_date", date);
      await runDigest({ send: true });
    }
  } catch (e) {
    console.error("[時計]", e);
    logEvent({ level: "error", source: "system", code: "scheduler_failed", message: String((e as Error)?.message || e) });
  } finally {
    running = false;
  }
}
