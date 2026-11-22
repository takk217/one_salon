import { createSalonWithOwner, normalizeEmail, requireOperator } from "@/lib/auth";
import { handle, HttpError, json, originOf, readJson } from "@/lib/http";
import { sendMail } from "@/lib/mail";

/** お店を追加して、オーナーに案内メールを送ります（運営者だけ）。 */
export const POST = handle(async (req: Request) => {
  await requireOperator();
  const b = await readJson(req, 4096);
  const name = String(b.name ?? "").trim().slice(0, 60);
  const email = normalizeEmail(b.email);
  if (!name) throw new HttpError(400, "bad_name", "店名を入れてください。");
  if (!email) throw new HttpError(400, "bad_email", "オーナーのメールアドレスの形を確かめてください。");
  createSalonWithOwner(name, email);
  const url = `${originOf(req)}/login`;
  const text = [
    `${name} 様`,
    "",
    "「サロン投稿・カルテ帳」のご利用の準備ができました。",
    "下のページを開いて、このメールアドレスでログインしてください（パスワードはありません。メールに届くコードで入ります）。",
    url,
    "",
    "スマホでは、開いたあとにホーム画面に追加すると、アプリのように使えます。",
    "使い方で困ったときは、アプリの右下の「？」から質問・問い合わせができます。"
  ].join("\n");
  let sent = false;
  try {
    sent = await sendMail(email, "【カルテ帳】ご利用の準備ができました", text);
  } catch (e) {
    console.error(e);
  }
  return json({ ok: true, sent, inviteText: sent ? undefined : text });
});
