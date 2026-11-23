import { mySalons, requireUser } from "@/lib/auth";
import { aiStatus } from "@/lib/claude";
import { APP_VERSION } from "@/lib/config";
import { getDb } from "@/lib/db";
import { handle, HttpError, json, readJson } from "@/lib/http";

export const GET = handle(async () => {
  const u = await requireUser();
  return json({
    user: { id: u.id, email: u.email, name: u.name, role: u.role, isOperator: u.isOperator },
    salon: { id: u.salonId, name: u.salonName },
    salons: mySalons(u.id),
    ai: aiStatus(),
    version: APP_VERSION
  });
});

/** 自分のユーザー名（画面の上に出す呼び名）を変えます。空にするとメールアドレスを表示します。 */
export const PATCH = handle(async (req: Request) => {
  const u = await requireUser();
  const body = await readJson(req, 4096);
  const name = String(body.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length > 30) throw new HttpError(400, "too_long", "ユーザー名は30文字までにしてください。");
  getDb().prepare("UPDATE users SET name = ? WHERE id = ?").run(name, u.id);
  return json({ ok: true, name });
});
