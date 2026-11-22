import { FAQ } from "@/lib/help-faq";
import { POLICY, REPLY_BY } from "@/lib/support-policy";

export const dynamic = "force-dynamic";
export const metadata = { title: "サポートについて｜カルテ帳" };

/** サポートの決まりごと。ログインしていなくても見られます。 */
export default function SupportPage() {
  const contact = process.env.SUPPORT_EMAIL || process.env.OPERATOR_EMAIL || "";
  const login = FAQ.filter(f => /ログイン|コード/.test(f.q));
  return (
    <main className="wrap support">
      <div className="top"><a className="btn ghost sm" href="/">← アプリに戻る</a></div>
      <h1 className="h settings-title">サポートについて</h1>

      <section className="card stack">
        <p style={{ margin: 0 }}>このアプリは少人数で運営しています。お返事は<b>{REPLY_BY}</b>です。昼間はお返事できませんが、使い方の質問はアプリの中でAIがその場でお答えします。</p>
        <dl className="plist" style={{ margin: 0 }}>
          {POLICY.map(([k, v]) => (
            <div className="prow" key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </section>

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>ログインできないとき</h2>
        {login.map(f => (
          <div key={f.q}>
            <p style={{ margin: 0, fontWeight: 700 }}>{f.q}</p>
            <p style={{ margin: "4px 0 0" }}>{f.a}</p>
          </div>
        ))}
        <p style={{ margin: 0 }}>
          それでも入れないときは、お店のオーナーに確認してもらうか
          {contact ? <>、<a href={`mailto:${contact}?subject=${encodeURIComponent("【カルテ帳】ログインできません")}`}>{contact}</a> にメールしてください（お店の名前と、ログインに使うメールアドレスを書いてください）。</> : "、運営者に連絡してください。"}
        </p>
      </section>

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>アプリが止まっているとき</h2>
        <p style={{ margin: 0 }}>サーバーは止まると自動で立ち上がり直します。アプリの上に「サーバーにつながりません」と出ているときは、入力中の内容はそのままにして、数分たってから保存し直してください。カルテを開けない間も、お店の営業（ご予約）には影響しません。</p>
      </section>
    </main>
  );
}
