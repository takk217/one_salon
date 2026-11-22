import { requireOperator } from "@/lib/auth";
import { getAnnouncement, setAnnouncement } from "@/lib/announcement";
import { handle, json, readJson } from "@/lib/http";

/** 全店のアプリの上に出すお知らせ（運営者だけ）。text を空にすると消します。 */
export const PUT = handle(async (req: Request) => {
  await requireOperator();
  const b = await readJson(req, 8 * 1024);
  const hours = Number(b.hours);
  setAnnouncement(String(b.text ?? ""), b.level === "warn" ? "warn" : "info", Number.isFinite(hours) && hours > 0 ? Math.min(hours, 24 * 30) : null);
  return json({ ok: true, announcement: getAnnouncement() });
});
