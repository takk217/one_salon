import { deleteSalon, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { logEvent } from "@/lib/events";
import { handle, HttpError, json, readJson } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/**
 * お店を消します（そのお店のオーナーだけ）。データも消えるので、確認のため店名を送ってもらいます。
 * 店名が空のお店は「削除」と入れてもらいます。
 */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  const b = await readJson(req, 4096);
  const salon = getDb().prepare("SELECT name FROM salons WHERE id = ?").get(id) as { name: string } | undefined;
  if (!salon) throw new HttpError(404, "not_found", "このお店は見つかりません。");
  const want = salon.name || "削除";
  if (String(b.confirm ?? "").trim() !== want) {
    throw new HttpError(400, "confirm", salon.name ? "確認のため、店名をそのまま入れてください。" : "確認のため「削除」と入れてください。");
  }
  const { removedUsers } = deleteSalon(u, id);
  logEvent({ level: "info", source: "server", code: "salon_deleted", message: `お店を削除：${salon.name || "（店名未設定）"}`, detail: `removedUsers=${removedUsers}`, salonId: id, userId: u.id });
  return json({ ok: true });
});
