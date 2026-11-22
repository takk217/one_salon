"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { categoryLabel } from "@/lib/support-policy";

/** 運営画面：夜に見る場所。問い合わせへの返事・お知らせ・お店の追加・エラーの確認。 */

type Salon = { id: string; name: string; createdAt: number; owners: string | null; members: number; customers: number; lastLoginAt: number | null; ai30: number; openInquiries: number };
type Inquiry = {
  id: string; salonName: string; email: string; category: string; body: string; page: string | null; helpLog: string | null; client: string | null;
  status: "open" | "done"; reply: string | null; repliedAt: number | null; aiPriority: string | null; aiSummary: string | null; aiReply: string | null; createdAt: number;
};
type Ev = { id: number; at: number; level: string; source: string; code: string; message: string | null; detail: string | null; path: string | null };
type Overview = {
  version: string; uptimeSec: number;
  stats: { salons: number; users: number; openInquiries: number; errors24h: number; aiToday: number };
  salons: Salon[]; inquiries: Inquiry[]; events: Ev[];
  announcement: { text: string; level: "info" | "warn"; at: number; until: number | null } | null;
  digestLast: { at: number; subject: string; sent: boolean } | null;
  backupLast: { at: number; file: string; bytes: number; ok: boolean; error?: string } | null;
  schedule: { digest: string; backup: string };
  checks: string[];
};

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let d: Record<string, unknown> = {};
  try { d = await res.json(); } catch { /* 本文なし */ }
  if (res.status === 401) location.href = "/login";
  if (!res.ok) throw new Error(String(d.userMessage || `うまくいきませんでした（${res.status}）`));
  return d;
}
const fmt = (t: number | null | undefined) => {
  if (!t) return "—";
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const uptime = (s: number) => (s < 3600 ? `${Math.round(s / 60)}分` : s < 86400 ? `${Math.round(s / 3600)}時間` : `${Math.round(s / 86400)}日`);

export default function OpsClient() {
  const [d, setD] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    try {
      setD((await call("GET", "/api/ops/overview")) as unknown as Overview);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!d || !location.hash.startsWith("#q-")) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [d]);

  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(n => (n === m ? "" : n)), 6000); };

  if (!d) return <main className="wrap ops"><p className="hint">{err || "読み込んでいます…"}</p></main>;
  const open = d.inquiries.filter(q => q.status === "open");
  const done = d.inquiries.filter(q => q.status === "done");

  return (
    <main className="wrap ops">
      <div className="top">
        <a className="btn ghost sm" href="/">← アプリ</a>
        <a className="btn ghost sm" href="/settings">設定</a>
        <button className="btn sm" type="button" onClick={() => void load()}>更新</button>
      </div>
      <h1 className="h settings-title">運営画面</h1>
      {err && <p className="err" role="alert">{err}</p>}
      {note && <p className="help-ok" role="status">{note}</p>}

      <section className="ops-stats" aria-label="いまの状況">
        <div className="ops-stat"><b>{d.stats.openInquiries}</b><span>まだ返事していない問い合わせ</span></div>
        <div className="ops-stat"><b>{d.stats.errors24h}</b><span>この24時間のエラー</span></div>
        <div className="ops-stat"><b>{d.stats.salons}</b><span>お店（{d.stats.users}人）</span></div>
        <div className="ops-stat"><b>{d.stats.aiToday}</b><span>今日のAIの利用</span></div>
        <div className="ops-stat"><b>{uptime(d.uptimeSec)}</b><span>連続で動いている時間（v{d.version}）</span></div>
      </section>

      {d.checks.length > 0 && (
        <section className="card stack" style={{ borderColor: "var(--warn)" }}>
          <h2 className="h3" style={{ margin: 0 }}>設定の確認</h2>
          <ul style={{ margin: 0, paddingLeft: 20 }}>{d.checks.map(c => <li key={c}>{c}</li>)}</ul>
        </section>
      )}

      <section className="card stack">
        <div className="prev-head"><h2 className="h3" style={{ margin: 0 }}>問い合わせ（未対応 {open.length}件）</h2></div>
        {open.length === 0 && <p className="hint" style={{ margin: 0 }}>未対応の問い合わせはありません。</p>}
        {open.map(q => <InquiryCard key={q.id} q={q} onDone={m => { flash(m); void load(); }} />)}
        {done.length > 0 && (
          <details open={showDone} onToggle={e => setShowDone((e.target as HTMLDetailsElement).open)}>
            <summary>対応済み（{done.length}件）</summary>
            <div className="stack" style={{ marginTop: 10 }}>{done.map(q => <InquiryCard key={q.id} q={q} onDone={m => { flash(m); void load(); }} />)}</div>
          </details>
        )}
      </section>

      <AnnouncementCard a={d.announcement} onSaved={m => { flash(m); void load(); }} />

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>夜のまとめ・バックアップ</h2>
        <dl className="plist" style={{ margin: 0 }}>
          <div className="prow"><dt>夜のまとめ</dt><dd>{d.schedule.digest === "off" ? "止めています（DIGEST_TIME=off）" : `毎日 ${d.schedule.digest}（日本時間）`}。前回：{d.digestLast ? `${fmt(d.digestLast.at)} ${d.digestLast.sent ? "送信済み" : "送れませんでした（メールの設定を確認）"}` : "まだ"}</dd></div>
          <div className="prow"><dt>バックアップ</dt><dd>{d.schedule.backup === "off" ? "止めています（BACKUP_TIME=off）" : `毎日 ${d.schedule.backup}`}。前回：{d.backupLast ? `${fmt(d.backupLast.at)} ${d.backupLast.ok ? `OK（${d.backupLast.file}、${(d.backupLast.bytes / 1024 / 1024).toFixed(1)}MB）` : `失敗：${d.backupLast.error}`}` : "まだ"}</dd></div>
        </dl>
        <DigestTools onDone={m => { flash(m); void load(); }} />
      </section>

      <SalonsCard salons={d.salons} onAdded={m => { flash(m); void load(); }} />

      <section className="card stack">
        <h2 className="h3" style={{ margin: 0 }}>エラー・できごと（新しい順）</h2>
        {d.events.length === 0 && <p className="hint" style={{ margin: 0 }}>まだありません。</p>}
        {d.events.length > 0 && (
          <div className="ops-scroll">
            <table className="ops-table">
              <thead><tr><th>時刻</th><th>種類</th><th>内容</th></tr></thead>
              <tbody>
                {d.events.map(e => (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmt(e.at)}</td>
                    <td><span className={`pill ${e.level === "error" ? "late" : e.level === "warn" ? "soon" : "later"}`}>{e.level === "error" ? "エラー" : e.level === "warn" ? "注意" : "記録"}</span><br /><span className="hint" style={{ margin: 0 }}>{e.source}/{e.code}</span></td>
                    <td style={{ overflowWrap: "anywhere" }}>
                      {e.message}{e.path ? <span className="hint" style={{ display: "block", margin: 0 }}>{e.path}</span> : null}
                      {e.detail && <details><summary className="hint">くわしく</summary><pre className="ops-pre" style={{ fontSize: 12 }}>{e.detail}</pre></details>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function InquiryCard({ q, onDone }: { q: Inquiry; onDone: (m: string) => void }) {
  const [reply, setReply] = useState(q.aiReply || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  let client: { ua?: string; standalone?: boolean; version?: string; screen?: string } = {};
  try { client = q.client ? JSON.parse(q.client) : {}; } catch { /* そのまま */ }
  const urgent = q.category === "down" || q.aiPriority === "高";

  async function send(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (reply.trim().length < 2) return setErr("返事を書いてください。");
    setBusy(true);
    try {
      const r = await call("PATCH", `/api/ops/inquiries/${q.id}`, { action: "reply", reply });
      onDone(r.sent ? `${q.email} に返事を送りました。` : "返事を保存しました（メールは送れませんでした。アプリの「送った問い合わせ」には出ます）。");
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function setStatus(status: "open" | "done") {
    setErr("");
    try {
      await call("PATCH", `/api/ops/inquiries/${q.id}`, { action: "status", status });
      onDone(status === "done" ? "対応済みにしました。" : "未対応に戻しました。");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <article id={`q-${q.id}`} className={`ops-q${urgent && q.status === "open" ? " urgent" : ""}`}>
      <div className="ops-meta">
        {q.category === "down" && <span className="pill late">急ぎ</span>}
        {q.aiPriority && q.category !== "down" && <span className={`pill ${q.aiPriority === "高" ? "late" : q.aiPriority === "中" ? "soon" : "later"}`}>AI：{q.aiPriority}</span>}
        <b style={{ color: "var(--ink)" }}>{q.salonName || "（店名未設定）"}</b>
        <span>{q.email}</span>
        <span>{categoryLabel(q.category)}</span>
        <span>{fmt(q.createdAt)}</span>
        {q.page && <span>画面：{q.page}</span>}
      </div>
      {q.aiSummary && <p className="hint" style={{ margin: 0 }}>要点：{q.aiSummary}</p>}
      <pre>{q.body}</pre>
      {q.helpLog && <details><summary className="hint">AIヘルプとのやりとり</summary><pre className="ops-pre" style={{ fontSize: 13 }}>{q.helpLog}</pre></details>}
      {(client.ua || client.version) && <p className="hint" style={{ margin: 0, overflowWrap: "anywhere" }}>{client.standalone ? "ホーム画面のアプリ" : "ブラウザ"}・v{client.version}・{client.screen}・{client.ua}</p>}
      {q.status === "done" ? (
        <>
          {q.reply && <div className="help-reply"><span className="hint" style={{ margin: 0 }}>送った返事（{fmt(q.repliedAt)}）</span><pre>{q.reply}</pre></div>}
          <div><button className="btn ghost sm" type="button" onClick={() => void setStatus("open")}>未対応に戻す</button></div>
        </>
      ) : (
        <form className="stack" onSubmit={send}>
          <div className="field">
            <label htmlFor={`r-${q.id}`}>返事{q.aiReply ? "（AIの案が入っています。直してから送ってください）" : ""}</label>
            <textarea id={`r-${q.id}`} rows={5} value={reply} onChange={e => setReply(e.target.value)} />
          </div>
          {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
          <div className="row" style={{ marginTop: 0 }}>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? "送っています…" : "返事を送る"}</button>
            <button className="btn ghost sm" type="button" onClick={() => void setStatus("done")}>返事せず対応済みにする</button>
          </div>
        </form>
      )}
    </article>
  );
}

function AnnouncementCard({ a, onSaved }: { a: Overview["announcement"]; onSaved: (m: string) => void }) {
  const [text, setText] = useState(a?.text || "");
  const [level, setLevel] = useState<"info" | "warn">(a?.level || "warn");
  const [hours, setHours] = useState("");
  const [err, setErr] = useState("");
  async function save(t: string) {
    setErr("");
    try {
      await call("PUT", "/api/ops/announcement", { text: t, level, hours: Number(hours) || null });
      onSaved(t.trim() ? "お知らせを出しました。全店のアプリの上に表示されます。" : "お知らせを消しました。");
      if (!t.trim()) setText("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <section className="card stack">
      <h2 className="h3" style={{ margin: 0 }}>お知らせ（全店のアプリの上に出ます）</h2>
      {a ? <p className="notice info" style={{ borderRadius: 10 }}><span>いま表示中：{a.text}{a.until ? `（${fmt(a.until)}まで）` : ""}</span></p> : <p className="hint" style={{ margin: 0 }}>いまは出していません。</p>}
      <div className="field">
        <label htmlFor="ann-text">文</label>
        <textarea id="ann-text" rows={2} maxLength={300} value={text} onChange={e => setText(e.target.value)} placeholder="例：AIの下書きが使いにくくなっています。今夜21時ごろに直します。カルテの保存はできます。" />
      </div>
      <div className="frow">
        <div className="field">
          <label htmlFor="ann-level">種類</label>
          <select id="ann-level" value={level} onChange={e => setLevel(e.target.value as "info" | "warn")}>
            <option value="warn">注意（閉じられない）</option>
            <option value="info">お知らせ（閉じられる）</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="ann-hours">自動で消す（時間後）</label>
          <input id="ann-hours" type="text" inputMode="numeric" value={hours} onChange={e => setHours(e.target.value.replace(/[^\d]/g, ""))} placeholder="空なら消すまで" />
        </div>
      </div>
      {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
      <div className="row" style={{ marginTop: 0 }}>
        <button className="btn primary" type="button" onClick={() => void save(text)} disabled={!text.trim()}>出す</button>
        {a && <button className="btn ghost" type="button" onClick={() => void save("")}>消す</button>}
      </div>
    </section>
  );
}

function DigestTools({ onDone }: { onDone: (m: string) => void }) {
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  async function run(kind: "preview" | "send" | "backup") {
    setErr("");
    setBusy(kind);
    try {
      if (kind === "backup") {
        const r = await call("POST", "/api/ops/backup", {});
        onDone(r.ok ? `バックアップを作りました（${r.file}）。` : `バックアップに失敗しました：${r.error}`);
      } else {
        const r = await call("POST", "/api/ops/digest", { send: kind === "send" });
        setPreview(String(r.text || ""));
        if (kind === "send") onDone(r.sent ? "夜のまとめを送りました。" : "まとめを作りましたが、メールは送れませんでした（SMTP_URL と OPERATOR_EMAIL を確認）。");
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="stack">
      <div className="row" style={{ marginTop: 0 }}>
        <button className="btn" type="button" disabled={!!busy} onClick={() => void run("preview")}>{busy === "preview" ? "作っています…" : "まとめを見る（送らない）"}</button>
        <button className="btn" type="button" disabled={!!busy} onClick={() => void run("send")}>{busy === "send" ? "送っています…" : "今すぐ送る"}</button>
        <button className="btn ghost" type="button" disabled={!!busy} onClick={() => void run("backup")}>{busy === "backup" ? "作っています…" : "今すぐバックアップ"}</button>
      </div>
      {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
      {preview && <pre className="prompt" style={{ maxHeight: 420, overflow: "auto" }}>{preview}</pre>}
    </div>
  );
}

function SalonsCard({ salons, onAdded }: { salons: Salon[]; onAdded: (m: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [invite, setInvite] = useState("");
  async function add(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setInvite("");
    setBusy(true);
    try {
      const r = await call("POST", "/api/ops/salons", { name, email });
      onAdded(r.sent ? `${name} を追加して、${email} に案内メールを送りました。` : `${name} を追加しました。メールを送れなかったので、下の案内文を送ってください。`);
      if (!r.sent && r.inviteText) setInvite(String(r.inviteText));
      setName("");
      setEmail("");
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card stack">
      <h2 className="h3" style={{ margin: 0 }}>お店（{salons.length}店）</h2>
      <div className="ops-scroll">
        <table className="ops-table">
          <thead><tr><th>店名</th><th>オーナー</th><th>人数</th><th>お客様</th><th>最終ログイン</th><th>AI（30日）</th><th>未対応</th></tr></thead>
          <tbody>
            {salons.map(s => (
              <tr key={s.id}>
                <td>{s.name || "（未設定）"}</td>
                <td style={{ overflowWrap: "anywhere" }}>{s.owners || "—"}</td>
                <td>{s.members}</td>
                <td>{s.customers}</td>
                <td style={{ whiteSpace: "nowrap" }}>{fmt(s.lastLoginAt)}</td>
                <td>{s.ai30}</td>
                <td>{s.openInquiries || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="stack" onSubmit={add} noValidate>
        <h3 className="h3" style={{ margin: "8px 0 0" }}>お店を追加</h3>
        <div className="frow">
          <div className="field grow"><label htmlFor="ns-name">店名</label><input id="ns-name" type="text" maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="例：nail salon Lune" /></div>
          <div className="field grow"><label htmlFor="ns-email">オーナーのメールアドレス</label><input id="ns-email" type="email" inputMode="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="owner@example.com" /></div>
        </div>
        {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
        <div className="row" style={{ marginTop: 0 }}><button className="btn primary" type="submit" disabled={busy || !name.trim() || !email.trim()}>{busy ? "追加しています…" : "追加して案内を送る"}</button></div>
        {invite && <pre className="prompt">{invite}</pre>}
      </form>
    </section>
  );
}
