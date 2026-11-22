import { requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const u = await requireOwner();
  const { id } = await ctx.params;
  if (id === u.id) throw new HttpError(400, "self", "自分自身は削除できません。");
  const db = getDb();
  const target = db.prepare("SELECT role FROM users WHERE id = ? AND salon_id = ?").get(id, u.salonId) as { role: string } | undefined;
  if (!target) throw new HttpError(404, "not_found");
  db.prepare("DELETE FROM users WHERE id = ? AND salon_id = ?").run(id, u.salonId);
  return json({ ok: true });
});
