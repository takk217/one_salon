/**
 * サポートの決まりごと。画面・AIの案内・受付メールで同じ文を使います。
 * 返事の目安を変えるときは、ここだけ直せば全部に反映されます。
 */

export const REPLY_BY = "翌営業日の夜まで";

export const POLICY: [string, string][] = [
  ["窓口", "アプリの右下の「？」→「問い合わせ」から送ってください。24時間受け付けます。"],
  ["返事", `${REPLY_BY}に、登録のメールアドレスへお返事します。昼間はお返事できません。`],
  ["使い方の質問", "「？」→「質問する」で、AIがその場でお答えします。"],
  ["止まったとき", "サーバーは自動で立ち上がり直します。いまの状況はアプリの上に表示します。"],
  ["データ", "毎日自動でバックアップしています。ほかのお店からは見えません。"],
  ["機能のご要望", "ありがたく参考にします。追加のお約束はできません。"]
];

export const INQUIRY_CATEGORIES = [
  { id: "howto", label: "使い方" },
  { id: "bug", label: "不具合・エラー" },
  { id: "down", label: "使えない（急ぎ）" },
  { id: "account", label: "ログイン・メンバー" },
  { id: "request", label: "ご要望" },
  { id: "other", label: "その他" }
] as const;

export type InquiryCategory = (typeof INQUIRY_CATEGORIES)[number]["id"];
export const categoryLabel = (id: string) => INQUIRY_CATEGORIES.find(c => c.id === id)?.label || "その他";
