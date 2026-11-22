"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type Member = { id: string; email: string; name: string; role: "owner" | "staff"; createdAt: number; lastLoginAt: number | null };
const ROLE_LABEL = { owner: "オーナー", staff: "スタッフ" } as const;

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* 本文なし */
  }
  if (res.status === 401) location.href = "/login";
  if (!res.ok) throw new Error(String(data.userMessage || "うまくいきませんでした。もう一度試してください。"));
  return data;
}
const fmt = (t: number | null) => {
  if (!t) return "まだログインしていません";
  const d = new Date(t);
  return `最終ログイン ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function SettingsClient({ email, name, role, salonName, isOperator }: { email: string; name: string; role: "owner" | "staff"; salonName: string; isOperator: boolean }) {
  const owner = role === "owner";
  const [members, setMembers] = useState<Member[]>([]);
  const [me, setMe] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<"staff" | "owner">("staff");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [invite, setInvite] = useState("");
  const [armed, setArmed] = useState("");
  const [myName, setMyName] = useState(name);
  const [savedName, setSavedName] = useState(name);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameErr, setNameErr] = useState("");
  const [nameNote, setNameNote] = useState("");

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setNameErr(""); setNameNote("");
    setNameBusy(true);
    try {
      const d = await call("PATCH", "/api/me", { name: myName });
      setMyName(String(d.name)); setSavedName(String(d.name));
      setNameNote(d.name ? "ユーザー名を保存しました。" : "ユーザー名を消しました。メールアドレスが表示されます。");
      await load();
    } catch (e2) {
      setNameErr((e2 as Error).message);
    } finally {
      setNameBusy(false);
    }
  }

  const load = useCallback(async () => {
    if (!owner) return;
    try {
      const d = await call("GET", "/api/members");
      setMembers(d.users as Member[]);
      setMe(String(d.me));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [owner]);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setErr(""); setNote(""); setInvite("");
    if (!newEmail.trim()) return setErr("メールアドレスを入れてください。");
    setBusy(true);
    try {
      const d = await call("POST", "/api/members", { email: newEmail, role: newRole });
      setNote(d.sent ? `${newEmail} に招待メールを送りました。` : `${newEmail} を登録しました。メールの送信が設定されていないため、下の案内文を送ってください。`);
      if (!d.sent && d.inviteText) setInvite(String(d.inviteText));
      setNewEmail("");
      await load();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    if (armed !== id) {
      setArmed(id);
      setTimeout(() => setArmed(a => (a === id ? "" : a)), 4000);
      return;
    }
    setArmed("");
    setErr("");
    try {
      await call("DELETE", `/api/members/${id}`);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function logout() {
    try { await call("POST", "/api/auth/logout", {}); } catch { /* そのまま移動 */ }
    location.href = "/login";
  }
  async function copyInvite() {
    try { await navigator.clipboard.writeText(invite); setNote("案内文をコピーしました。"); } catch { setNote("コピーできませんでした。文章を選んでコピーしてください。"); }
  }

  return (
    <main className="wrap settings">
      <div className="top">
        <a className="btn ghost sm" href="/">← アプリに戻る</a>
        {isOperator && <a className="btn sm" href="/ops" style={{ marginLeft: 8 }}>運営画面</a>}
      </div>
      <h1 className="h settings-title">設定</h1>

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>アカウント</h2>
        <p style={{ margin: 0, overflowWrap: "anywhere" }}>{savedName || email}<span className={`pill ${owner ? "late" : "later"}`} style={{ marginLeft: 8 }}>{ROLE_LABEL[role]}</span></p>
        {savedName && <p className="hint" style={{ margin: 0, overflowWrap: "anywhere" }}>ログイン用メール：{email}</p>}
        {salonName && <p className="hint" style={{ margin: 0 }}>お店：{salonName}</p>}
        <form className="stack" onSubmit={saveName} noValidate>
          <div className="field">
            <label htmlFor="my-name">ユーザー名（画面の上に表示されます）</label>
            <input id="my-name" type="text" maxLength={30} autoComplete="nickname" value={myName} onChange={e => setMyName(e.target.value)} placeholder="例：いとう" />
          </div>
          {nameErr && <p className="err" role="alert">{nameErr}</p>}
          <div className="row" style={{ marginTop: 0 }}>
            <button className="btn primary" type="submit" disabled={nameBusy || myName.trim() === savedName}>{nameBusy ? "保存しています…" : "保存"}</button>
            <span className="hint" role="status" style={{ margin: 0 }}>{nameNote}</span>
          </div>
        </form>
        <div><button className="btn" type="button" onClick={logout}>ログアウト</button></div>
      </section>

      {owner && (
        <section className="card stack">
          <h2 className="h3" style={{ margin: 0 }}>メンバー</h2>
          <p className="hint" style={{ margin: 0 }}>招待した人だけがログインできます。スタッフには、スタッフの評価の画面は表示されません。</p>
          <ul className="cl">
            {members.map(m => (
              <li key={m.id} className="member">
                <div style={{ minWidth: 0 }}>
                  <div className="cn" style={{ fontWeight: 700, overflowWrap: "anywhere" }}>{m.name || m.email}{m.id === me ? "（自分）" : ""}</div>
                  {m.name && <div className="cs hint" style={{ margin: 0, overflowWrap: "anywhere" }}>{m.email}</div>}
                  <div className="cs hint" style={{ margin: 0 }}>{fmt(m.lastLoginAt)}</div>
                </div>
                <span className={`pill ${m.role === "owner" ? "late" : "later"}`}>{ROLE_LABEL[m.role]}</span>
                {m.id !== me && (
                  <button className="btn ghost sm danger" type="button" onClick={() => remove(m.id)}>
                    {armed === m.id ? "もう一度押すと削除" : "削除"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <form className="stack" onSubmit={add} noValidate>
            <h3 className="h3" style={{ margin: "8px 0 0" }}>メンバーを招待</h3>
            <div className="frow">
              <div className="field grow">
                <label htmlFor="inv-email">メールアドレス</label>
                <input id="inv-email" type="email" inputMode="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="staff@example.com" />
              </div>
              <div className="field">
                <label htmlFor="inv-role">役割</label>
                <select id="inv-role" value={newRole} onChange={e => setNewRole(e.target.value as "staff" | "owner")}>
                  <option value="staff">スタッフ</option>
                  <option value="owner">オーナー</option>
                </select>
              </div>
            </div>
            {err && <p className="err" role="alert">{err}</p>}
            <div className="row" style={{ marginTop: 0 }}>
              <button className="btn primary" type="submit" disabled={busy}>{busy ? "登録しています…" : "招待する"}</button>
              <span className="hint" role="status" style={{ margin: 0 }}>{note}</span>
            </div>
            {invite && (
              <div className="stack">
                <pre className="prompt">{invite}</pre>
                <div><button className="btn ghost sm" type="button" onClick={copyInvite}>案内文をコピー</button></div>
              </div>
            )}
          </form>
        </section>
      )}

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>困ったとき</h2>
        <p style={{ margin: 0 }}>右下の「？」から、使い方の質問（AIがその場でお答えします）と、問い合わせができます。</p>
        <p className="hint" style={{ margin: 0 }}><a href="/support">サポートについて</a></p>
      </section>

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>ホーム画面に追加する</h2>
        <dl className="plist" style={{ margin: 0 }}>
          <div className="prow"><dt>iPhone・iPad</dt><dd>Safariでこのページを開き、共有ボタン（□に↑）→「ホーム画面に追加」。追加したアイコンから開いたときは、メールのコードでログインします。</dd></div>
          <div className="prow"><dt>Android</dt><dd>Chromeでこのページを開き、右上の︙→「ホーム画面に追加」または「アプリをインストール」。</dd></div>
          <div className="prow"><dt>パソコン</dt><dd>Chrome・Edgeのアドレスバーの右にある「インストール」ボタン。</dd></div>
        </dl>
      </section>
    </main>
  );
}
