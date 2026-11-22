import { kvDelete, kvGet, kvSet } from "./kv";

/** 全店のアプリの上に出す「お知らせ」。メンテナンスや障害のときに運営画面から出します。 */
export type Announcement = { text: string; level: "info" | "warn"; at: number; until: number | null };

export function getAnnouncement(): Announcement | null {
  const a = kvGet<Announcement>("announcement");
  if (!a || !a.text) return null;
  if (a.until && a.until < Date.now()) return null;
  return a;
}

export function setAnnouncement(text: string, level: "info" | "warn", hours: number | null) {
  const t = text.trim().slice(0, 300);
  if (!t) return kvDelete("announcement");
  kvSet("announcement", { text: t, level, at: Date.now(), until: hours ? Date.now() + hours * 60 * 60 * 1000 : null } satisfies Announcement);
}
