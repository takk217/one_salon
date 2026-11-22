import nodemailer from "nodemailer";

/** メールを送ります。SMTP_URL が未設定なら送らずに false を返します（内容はターミナルに出します）。 */
export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  const url = process.env.SMTP_URL;
  if (!url) {
    console.log(`\n[メール未設定のため表示のみ] 宛先: ${to}\n件名: ${subject}\n${text}\n`);
    return false;
  }
  const transport = nodemailer.createTransport(url);
  await transport.sendMail({ from: process.env.MAIL_FROM || undefined, to, subject, text });
  return true;
}

export const showLoginCodeOnScreen = () => process.env.SHOW_LOGIN_CODE === "1";
