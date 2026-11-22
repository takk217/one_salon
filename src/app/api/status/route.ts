import { getAnnouncement } from "@/lib/announcement";
import { APP_VERSION } from "@/lib/config";

/** アプリの上に出す「お知らせ」と、サーバーが動いているか。ログインしていなくても見られます。 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const a = getAnnouncement();
    return Response.json(
      { ok: true, version: APP_VERSION, announcement: a ? { text: a.text, level: a.level, at: a.at } : null },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    console.error("[status]", e);
    return Response.json({ ok: false, version: APP_VERSION, announcement: null }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
