import { canRequestLogin, createLoginCode, normalizeEmail } from "@/lib/auth";
import { handle, HttpError, json, originOf, readJson } from "@/lib/http";
import { sendMail, showLoginCodeOnScreen } from "@/lib/mail";

export const POST = handle(async (req: Request) => {
  const body = await readJson(req, 4096);
  const email = normalizeEmail(body.email);
  if (!email) throw new HttpError(400, "bad_email", "メールアドレスの形を確かめてください。");
  // 登録されていないアドレスでも、同じ返事を返します（登録の有無を外から調べられないように）
  if (!canRequestLogin(email)) {
    console.log(`[ログイン] 未登録のメールアドレスからの依頼: ${email}`);
    return json({ ok: true });
  }
  const { code, linkToken, minutes } = createLoginCode(email);
  const link = `${originOf(req)}/api/auth/link?t=${encodeURIComponent(linkToken)}`;
  const text = [
    "サロン投稿・カルテ帳のログインコードです。",
    "",
    `ログインコード：${code}`,
    "",
    "ホーム画面に追加したアプリで開いている場合は、このコードを入力してください。",
    "ブラウザで開いている場合は、下のリンクを押してもログインできます。",
    link,
    "",
    `コードとリンクの有効期限は${minutes}分です。心当たりがない場合は、このメールを破棄してください。`
  ].join("\n");
  const sent = await sendMail(email, `ログインコード ${code}`, text);
  return json({ ok: true, sent, ...(showLoginCodeOnScreen() ? { devCode: code, devLink: link } : {}) });
});
