import { removeMember, requireOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

/** いま開いているお店から外します（ほかのお店には残ります）。 */
export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const u = await requireOwner();
  const { id } = await ctx.params;
  if (id === u.id) throw new HttpError(400, "self", "自分自身は外せません。");
  const target = getDb().prepare("SELECT role FROM memberships WHERE user_id = ? AND salon_id = ?").get(id, u.salonId) as { role: string } | undefined;
  if (!target) throw new HttpError(404, "not_found");
  removeMember(u.salonId, id);
  return json({ ok: true });
});
