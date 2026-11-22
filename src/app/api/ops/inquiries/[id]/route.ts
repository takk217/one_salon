import { requireOperator } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { jst } from "@/lib/events";
import { handle, HttpError, json, readJson } from "@/lib/http";
import { sendMail } from "@/lib/mail";

/**
 * 問い合わせへの返事・状態の変更（運営者だけ）。
 * { action: "reply", reply }  → メールで返事を送り、対応済みにする（アプリの「送った問い合わせ」にも出ます）
 * { action: "status", status: "open"|"done" }
 */
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  await requireOperator();
  const { id } = await ctx.params;
  const b = await readJson(req, 32 * 1024);
  const db = getDb();
  const row = db.prepare("SELECT id, email, body, created_at AS createdAt FROM inquiries WHERE id = ?").get(id) as
    | { id: string; email: string; body: string; createdAt: number }
    | undefined;
  if (!row) throw new HttpError(404, "not_found", "見つかりません。");

  if (b.action === "status") {
    const status = b.status === "done" ? "done" : "open";
    db.prepare("UPDATE inquiries SET status = ? WHERE id = ?").run(status, id);
    return json({ ok: true });
  }
  if (b.action === "reply") {
    const reply = String(b.reply ?? "").trim();
    if (reply.length < 2) throw new HttpError(400, "too_short", "返事を書いてください。");
    if (reply.length > 4000) throw new HttpError(413, "too_large", "返事は4000文字までです。");
    const text = [
      reply,
      "",
      "――――――――",
      "このメールへの返信では届かないことがあります。続きはアプリの右下の「？」→「問い合わせ」から送ってください。",
      "",
      `―― ${jst(row.createdAt)} にいただいたお問い合わせ ――`,
      row.body
    ].join("\n");
    const sent = await sendMail(row.email, "【カルテ帳】お問い合わせへのお返事", text).catch(e => {
      console.error(e);
      return false;
    });
    db.prepare("UPDATE inquiries SET reply = ?, replied_at = ?, status = 'done' WHERE id = ?").run(reply, Date.now(), id);
    return json({ ok: true, sent });
  }
  throw new HttpError(400, "bad_request");
});
