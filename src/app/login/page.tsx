"use client";
import { useEffect, useState, type FormEvent } from "react";

type Step = "email" | "code";

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* 本文なし */
  }
  if (!res.ok) throw new Error(String(data.userMessage || "うまくいきませんでした。もう一度試してください。"));
  return data;
}

export default function LoginPage() {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [dev, setDev] = useState<{ code?: string; link?: string }>({});

  useEffect(() => {
    if (new URLSearchParams(location.search).get("e") === "link") {
      setErr("リンクの有効期限が切れているか、すでに使われています。もう一度コードを送ってください。");
    }
  }, []);

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setErr("");
    if (!email.trim()) return setErr("メールアドレスを入れてください。");
    setBusy(true);
    try {
      const d = await post("/api/auth/request", { email });
      setDev({ code: d.devCode as string | undefined, link: d.devLink as string | undefined });
      setNote(
        d.sent === false
          ? "メールの送信が設定されていないため、コードはサーバーを動かしているパソコンの画面（ターミナル）に表示されています。"
          : "登録されているメールアドレスなら、6桁のコードを送りました。メールを確認してください（数分かかることがあります）。"
      );
      setStep("code");
      setCode("");
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setErr("");
    const c = code.replace(/\D/g, "");
    if (c.length !== 6) return setErr("6桁の数字を入れてください。");
    setBusy(true);
    try {
      await post("/api/auth/verify", { email, code: c });
      location.replace("/");
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="brand auth-brand">
        <div className="mark" aria-hidden="true">
          <i style={{ height: 16, background: "#C98B98" }} />
          <i style={{ height: 24, background: "#E8A9B6" }} />
          <i style={{ height: 30, background: "#A3445E" }} />
          <i style={{ height: 24, background: "#E7CDD3" }} />
          <i style={{ height: 16, background: "#C98B98" }} />
        </div>
        <div>
          <h1>サロン投稿・カルテ帳</h1>
          <p>下書きはAI、決めるのはあなた。</p>
        </div>
      </div>

      <div className="card stack">
        {step === "email" ? (
          <form className="stack" onSubmit={sendCode} noValidate>
            <h2 className="h" style={{ margin: 0 }}>ログイン</h2>
            <p className="hint" style={{ margin: 0 }}>メールアドレスに、6桁のログインコードを送ります。パスワードはいりません。</p>
            <div className="field">
              <label htmlFor="email">メールアドレス</label>
              <input id="email" type="email" inputMode="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "送っています…" : "コードを送る"}</button>
          </form>
        ) : (
          <form className="stack" onSubmit={verify} noValidate>
            <h2 className="h" style={{ margin: 0 }}>コードを入力</h2>
            <p className="hint" style={{ margin: 0 }}>{note}</p>
            <p className="hint" style={{ margin: 0 }}>送り先：{email}</p>
            {dev.code && (
              <p className="note" style={{ margin: 0 }}>
                試用モード（SHOW_LOGIN_CODE=1）のため、コードを表示しています：<b style={{ fontVariantNumeric: "tabular-nums" }}>{dev.code}</b>
              </p>
            )}
            <div className="field">
              <label htmlFor="code">6桁のコード</label>
              <input
                id="code" className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
                value={code} onChange={e => setCode(e.target.value)} placeholder="123456"
              />
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "確認しています…" : "ログイン"}</button>
            <div className="row" style={{ marginTop: 0 }}>
              <button className="btn ghost sm" type="button" onClick={() => sendCode()} disabled={busy}>コードを送り直す</button>
              <button className="btn ghost sm" type="button" onClick={() => { setStep("email"); setErr(""); }}>メールアドレスを変える</button>
            </div>
          </form>
        )}
      </div>
      <p className="hint auth-foot">
        ホーム画面に追加したアプリでは、メールのリンクではなく、コードを入力してください（iPhoneでは、リンクを押すとSafariのほうでログインしてしまうためです）。
      </p>
      <p className="hint auth-foot"><a href="/support">ログインできないとき</a></p>
    </main>
  );
}
