import { addSalon, mySalons, requireUser } from "@/lib/auth";
import { handle, HttpError, json, readJson } from "@/lib/http";

/** 自分が入っているお店の一覧と、いま開いているお店。 */
export const GET = handle(async () => {
  const u = await requireUser();
  return json({ salons: mySalons(u.id), current: u.salonId });
});

/** お店を追加します（どこかのお店のオーナーだけ）。追加したお店に切り替わります。 */
export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  const b = await readJson(req, 4096);
  const name = String(b.name ?? "").replace(/\s+/g, " ").trim();
  if (!name) throw new HttpError(400, "bad_name", "店名を入れてください。");
  if (name.length > 60) throw new HttpError(400, "too_long", "店名は60文字までにしてください。");
  const id = addSalon(u, name);
  return json({ ok: true, id });
});
