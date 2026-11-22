import { getDb } from "./db";
import { HttpError } from "./http";
import type { SessionUser } from "./auth";

/**
 * お店ごとのデータ（1件＝1つのJSON）。
 *   customer : お客様のカルテ（来店の記録・まとめを含む）  … 全員が読み書き
 *   staff    : スタッフの評価の記録とまとめ（管理者用）      … オーナーだけ
 *   t0       : T0 お店の基本情報（id は main）              … 全員が読み、オーナーが書く
 *   settings : 投稿画像の設定（id は me＝本人）             … 本人だけ
 *   booking  : 予約台帳（1件＝1予約。data.date で日付をしぼれる） … 全員が読み書き
 *   hours    : 営業時間と空き枠の出し方（id は main）       … 全員が読み、オーナーが書く
 */
type Access = "any" | "owner" | "self";
const KINDS: Record<string, { list: boolean; read: Access; write: Access; fixedId?: string; max?: number; byDate?: boolean }> = {
  customer: { list: true, read: "any", write: "any" },
  staff: { list: true, read: "owner", write: "owner" },
  t0: { list: false, read: "any", write: "owner", fixedId: "main" },
  settings: { list: false, read: "self", write: "self" },
  booking: { list: true, read: "any", write: "any", max: 50000, byDate: true },
  hours: { list: false, read: "any", write: "owner", fixedId: "main" }
};
const MAX_DOC_BYTES = 256 * 1024;
const MAX_DOCS_PER_KIND = 5000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function kindOf(kind: string) {
  const k = KINDS[kind];
  if (!k) throw new HttpError(404, "not_found");
  return k;
}
function allowed(u: SessionUser, a: Access) {
  return a === "any" || a === "self" || (a === "owner" && u.role === "owner");
}
function resolveId(u: SessionUser, kind: string, id: string) {
  const k = kindOf(kind);
  if (k.read === "self") {
    if (id !== "me") throw new HttpError(404, "not_found");
    return u.id;
  }
  if (k.fixedId && id !== k.fixedId) throw new HttpError(404, "not_found");
  if (!ID_RE.test(id)) throw new HttpError(400, "bad_id");
  return id;
}

/** from（YYYY-MM-DD）を渡すと、日付のある種類（予約）はその日以降だけを返します。 */
export function listDocs(u: SessionUser, kind: string, from?: string | null) {
  const k = kindOf(kind);
  if (!k.list) throw new HttpError(404, "not_found");
  if (!allowed(u, k.read)) throw new HttpError(403, "forbidden", "この画面はオーナーだけが見られます。");
  const since = k.byDate && from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null;
  const rows = (since
    ? getDb()
        .prepare("SELECT id, data, updated_at FROM docs WHERE salon_id = ? AND kind = ? AND json_extract(data, '$.date') >= ? ORDER BY updated_at")
        .all(u.salonId, kind, since)
    : getDb()
        .prepare("SELECT id, data, updated_at FROM docs WHERE salon_id = ? AND kind = ? ORDER BY updated_at")
        .all(u.salonId, kind)) as { id: string; data: string; updated_at: number }[];
  return rows.map(r => ({ id: r.id, data: JSON.parse(r.data), updatedAt: r.updated_at }));
}

export function getDoc(u: SessionUser, kind: string, id: string) {
  const k = kindOf(kind);
  if (!allowed(u, k.read)) throw new HttpError(403, "forbidden");
  const realId = resolveId(u, kind, id);
  const row = getDb()
    .prepare("SELECT data, updated_at FROM docs WHERE salon_id = ? AND kind = ? AND id = ?")
    .get(u.salonId, kind, realId) as { data: string; updated_at: number } | undefined;
  if (!row) return { id, data: null, updatedAt: null };
  return { id, data: JSON.parse(row.data), updatedAt: row.updated_at };
}

export function putDoc(u: SessionUser, kind: string, id: string, data: Record<string, unknown>) {
  const k = kindOf(kind);
  if (!allowed(u, k.write)) throw new HttpError(403, "forbidden", "この内容はオーナーだけが変更できます。");
  const realId = resolveId(u, kind, id);
  const { id: _drop, ...body } = data;
  void _drop;
  const text = JSON.stringify(body);
  if (Buffer.byteLength(text) > MAX_DOC_BYTES) throw new HttpError(413, "quota_exceeded", "1件のデータが大きすぎます。古い記録を削除してください。");
  const db = getDb();
  const exists = db.prepare("SELECT 1 FROM docs WHERE salon_id = ? AND kind = ? AND id = ?").get(u.salonId, kind, realId);
  if (!exists) {
    const n = (db.prepare("SELECT COUNT(*) AS n FROM docs WHERE salon_id = ? AND kind = ?").get(u.salonId, kind) as { n: number }).n;
    if (n >= (k.max ?? MAX_DOCS_PER_KIND)) throw new HttpError(413, "quota_exceeded", "保存できる件数の上限に達しました。");
  }
  const t = Date.now();
  db.prepare(
    `INSERT INTO docs (salon_id, kind, id, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (salon_id, kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).run(u.salonId, kind, realId, text, t, u.id);
  if (kind === "t0" && typeof body.name === "string") {
    db.prepare("UPDATE salons SET name = ? WHERE id = ?").run(String(body.name).slice(0, 120), u.salonId);
  }
  return { id, updatedAt: t };
}

export function deleteDoc(u: SessionUser, kind: string, id: string) {
  const k = kindOf(kind);
  if (!allowed(u, k.write)) throw new HttpError(403, "forbidden", "この内容はオーナーだけが削除できます。");
  const realId = resolveId(u, kind, id);
  getDb().prepare("DELETE FROM docs WHERE salon_id = ? AND kind = ? AND id = ?").run(u.salonId, kind, realId);
  return { ok: true };
}

/** 担当者のドロップダウン用。スタッフの名前だけを返します（評価の記録は返しません）。 */
export function staffNames(u: SessionUser): string[] {
  const rows = getDb()
    .prepare("SELECT json_extract(data, '$.name') AS name, json_extract(data, '$.createdAt') AS c FROM docs WHERE salon_id = ? AND kind = 'staff' ORDER BY c")
    .all(u.salonId) as { name: string | null }[];
  return rows.map(r => String(r.name || "").trim()).filter(Boolean);
}
