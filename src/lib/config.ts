import pkg from "../../package.json";

/** 環境変数から読む設定のうち、いくつかの場所で使うもの。 */

export const APP_VERSION: string = pkg.version;

const norm = (v: string | undefined) => {
  const s = String(v ?? "").trim().toLowerCase();
  return s && s.includes("@") ? s : null;
};

/** 運営者（自分）のメールアドレス。全店の問い合わせ・夜のまとめ・エラーの知らせがここに届きます。 */
export const operatorEmail = () => norm(process.env.OPERATOR_EMAIL);

/** メールに載せるURL（夜のまとめなど、画面から呼ばれない処理で使います）。 */
export const appUrl = () => String(process.env.APP_URL || "").trim().replace(/\/+$/, "");

/** エラーが起きたとき、すぐ運営者にメールするか（夜のまとめには、どちらでも入ります）。 */
export const alertByMail = () => process.env.ALERT_EMAIL !== "0";
