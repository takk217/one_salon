import { requireUser, switchSalon } from "@/lib/auth";
import { handle, json, readJson } from "@/lib/http";

/** 開くお店を切り替えます。 */
export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  const b = await readJson(req, 4096);
  switchSalon(u, String(b.salonId ?? ""));
  return json({ ok: true });
});
