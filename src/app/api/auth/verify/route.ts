import { SESSION_COOKIE, normalizeEmail, sessionCookieOptions, verifyCode } from "@/lib/auth";
import { handle, HttpError, isHttps, json, readJson } from "@/lib/http";

export const POST = handle(async (req: Request) => {
  const body = await readJson(req, 4096);
  const email = normalizeEmail(body.email);
  const code = String(body.code ?? "").replace(/\D/g, "");
  if (!email) throw new HttpError(400, "bad_email", "メールアドレスの形を確かめてください。");
  const token = verifyCode(email, code);
  const res = json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(isHttps(req)));
  return res;
});
