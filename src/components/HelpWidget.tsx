"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { FAQ } from "@/lib/help-faq";
import { INQUIRY_CATEGORIES, REPLY_BY, categoryLabel } from "@/lib/support-policy";

/**
 * 右下の「？」。
 * - 質問する：よくある質問はその場で答えを出し（AIを使わない）、それ以外はClaudeが使い方ガイドをもとに答えます。
 * - 問い合わせ：運営者に送ります。返事は夜。送った問い合わせと返事もここで見られます。
 */

type Turn = { role: "user" | "assistant"; text: string; faq?: boolean; error?: boolean };
type Inquiry = { id: string; category: string; body: string; status: "open" | "done"; reply: string | null; createdAt: number; repliedAt: number | null };
type Tab = "ask" | "contact";

const PAGE_NAMES: Record<string, string> = {
  "#home": "ホーム", "#post": "投稿画像", "#karte": "カルテ", "#tpl": "テンプレート", "#staff": "スタッフ", settings: "設定"
};
const PLACEHOLDER: Record<string, string> = {
  howto: "例：予約表の画像で、休みの日を入れる方法がわかりません。",
  bug: "例：カルテで「Claudeで要約して保存」を押すと「うまくいきませんでした」と出ます。いつから・どの画面で・何を押したかを書いてください。",
  down: "例：朝から、アプリを開くと「サーバーにつながりません」と出て使えません。",
  account: "例：スタッフを招待したのに、ログインのコードが届かないそうです。",
  request: "例：カルテに写真を付けられるとうれしいです。",
  other: "ご自由にお書きください。"
};

function aiMessage(code: string) {
  if (code === "daily_limit") return "今日のAIの利用回数の上限に達しました。下のよくある質問か、問い合わせをご利用ください。";
  if (code === "rate_limited") return "AIが混み合っています。少し時間をおいて、もう一度送ってください。";
  if (code === "not_configured" || code === "bad_api_key") return "AIの案内は、いま使えません。下のよくある質問か、問い合わせをご利用ください。";
  if (code === "session_expired") return "ログインが切れました。もう一度ログインしてください。";
  if (code === "prompt_too_large") return "質問が長すぎます。短くしてください。";
  if (code === "cancelled") return "止めました。";
  if (code === "unavailable") return "サーバーにつながりません。通信を確かめて、もう一度送ってください。";
  return "うまく答えられませんでした。もう一度送るか、問い合わせから送ってください。";
}
const fmt = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function HelpWidget({ email, aiEnabled, version }: { email: string; aiEnabled: boolean; version: string }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("ask");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState("howto");
  const [body, setBody] = useState("");
  const [attach, setAttach] = useState(true);
  const [sending, setSending] = useState(false);
  const [cErr, setCErr] = useState("");
  const [cNote, setCNote] = useState("");
  const [list, setList] = useState<Inquiry[] | null>(null);
  const [listErr, setListErr] = useState("");
  const fabRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const page = () => {
    if (typeof location === "undefined") return "";
    if (location.pathname.startsWith("/settings")) return PAGE_NAMES.settings;
    return PAGE_NAMES[location.hash || "#home"] || "ホーム";
  };

  const loadList = useCallback(async () => {
    setListErr("");
    try {
      const res = await fetch("/api/inquiries", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error();
      const d = await res.json();
      setList(d.inquiries as Inquiry[]);
    } catch {
      setListErr("送った問い合わせを読み込めませんでした。");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const t = setTimeout(() => panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus(), 30);
    return () => {
      clearTimeout(t);
      document.documentElement.style.overflow = prev;
    };
  }, [open, tab]);

  // 開くたびに読み直す（夜に返事が届いていることがあるため）
  useEffect(() => {
    if (open && tab === "contact") void loadList();
  }, [open, tab, loadList]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [turns]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ tab?: Tab }>).detail;
      setTab(d?.tab || "ask");
      setOpen(true);
    };
    window.addEventListener("salon:help", onOpen);
    return () => window.removeEventListener("salon:help", onOpen);
  }, []);

  function close() {
    abortRef.current?.abort();
    setOpen(false);
    setTimeout(() => fabRef.current?.focus(), 0);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab" || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>("button, [href], input, select, textarea")).filter(el => !el.hasAttribute("disabled") && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function askFaq(i: number) {
    const f = FAQ[i];
    setTurns(t => [...t, { role: "user", text: f.q }, { role: "assistant", text: f.a, faq: true }]);
  }

  async function ask(e?: FormEvent) {
    e?.preventDefault();
    const question = q.trim();
    if (!question || busy) return;
    const history = turns.filter(t => !t.error).map(t => ({ role: t.role, text: t.text }));
    setTurns(t => [...t, { role: "user", text: question }, { role: "assistant", text: "" }]);
    setQ("");
    setBusy(true);
    const ctl = new AbortController();
    abortRef.current = ctl;
    const put = (text: string, error = false) =>
      setTurns(t => {
        const c = t.slice();
        c[c.length - 1] = { role: "assistant", text, error };
        return c;
      });
    let text = "";
    try {
      const res = await fetch("/api/help", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history, page: page() }),
        signal: ctl.signal
      });
      if (!res.ok) {
        let code = "upstream_error";
        try { code = (await res.json()).code || code; } catch { /* 本文なし */ }
        if (res.status === 401) code = "session_expired";
        if (res.status >= 502) window.dispatchEvent(new CustomEvent("salon:net", { detail: { ok: false } }));
        throw { code };
      }
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const m = JSON.parse(line);
          if (typeof m.d === "string") { text += m.d; put(text); }
          else if (m.error) throw { code: m.error };
        }
      }
      if (!text.trim()) throw { code: "empty" };
    } catch (err) {
      const raw = err as { code?: string; name?: string };
      const code = raw?.name === "AbortError" ? "cancelled" : raw?.code || "unavailable";
      if (code === "unavailable") window.dispatchEvent(new CustomEvent("salon:net", { detail: { ok: false } }));
      put(text ? `${text}\n\n（${aiMessage(code)}）` : aiMessage(code), true);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  function toContact() {
    setAttach(turns.length > 0);
    setCErr("");
    setCNote("");
    setTab("contact");
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    setCErr("");
    setCNote("");
    if (body.trim().length < 5) return setCErr("内容をもう少しくわしく書いてください。");
    setSending(true);
    try {
      const res = await fetch("/api/inquiries", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          body,
          page: page(),
          helpLog: attach ? turns.filter(t => t.text).map(t => ({ role: t.role, text: t.text })) : [],
          client: {
            ua: navigator.userAgent,
            standalone: window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true,
            version,
            screen: `${window.innerWidth}x${window.innerHeight}`
          }
        })
      });
      let d: Record<string, unknown> = {};
      try { d = await res.json(); } catch { /* 本文なし */ }
      if (!res.ok) throw new Error(String(d.userMessage || "送れませんでした。通信を確かめて、もう一度押してください。"));
      setBody("");
      setCNote(`送りました。返事は${REPLY_BY}に、${email} へお送りします。`);
      await loadList();
    } catch (err) {
      setCErr((err as Error).message || "送れませんでした。");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button ref={fabRef} type="button" className="help-fab" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span className="help-fab-q" aria-hidden="true">？</span>
        <span className="help-fab-t">困ったら</span>
      </button>
      {open && (
        <div className="help-back" onClick={e => { if (e.target === e.currentTarget) close(); }}>
          <div ref={panelRef} className="help-panel" role="dialog" aria-modal="true" aria-labelledby="help-title" onKeyDown={onKey}>
            <div className="help-head">
              <h2 id="help-title" className="h3" style={{ margin: 0 }}>困ったときは</h2>
              <button type="button" className="btn ghost sm" onClick={close}>閉じる</button>
            </div>
            <div className="seg help-tabs" role="tablist" aria-label="ヘルプの切り替え">
              <button type="button" role="tab" aria-selected={tab === "ask"} className={tab === "ask" ? "on" : ""} onClick={() => setTab("ask")}>質問する</button>
              <button type="button" role="tab" aria-selected={tab === "contact"} className={tab === "contact" ? "on" : ""} onClick={() => setTab("contact")}>問い合わせ</button>
            </div>

            {tab === "ask" && (
              <div className="help-body" role="tabpanel">
                <div className="help-log" ref={logRef} aria-live="polite">
                  {turns.length === 0 && (
                    <p className="hint" style={{ margin: 0 }}>
                      {aiEnabled ? "使い方の質問に、AIがその場でお答えします。下のよくある質問を押すか、質問を書いて送ってください。" : "AIの案内は、いま使えません。よくある質問を押すと答えが出ます。解決しないときは「問い合わせ」から送ってください。"}
                    </p>
                  )}
                  {turns.map((t, i) => (
                    <div key={i} className={`help-msg ${t.role}${t.error ? " error" : ""}`}>
                      {t.role === "assistant" && !t.text ? <span className="hint" style={{ margin: 0 }}>考えています…</span> : t.text}
                      {t.role === "assistant" && t.faq && <span className="help-tag">よくある質問</span>}
                    </div>
                  ))}
                </div>
                <details className="help-faq" open={turns.length === 0}>
                  <summary>よくある質問</summary>
                  <div className="help-chips">
                    {FAQ.map((f, i) => (
                      <button key={f.q} type="button" className="btn sm" onClick={() => askFaq(i)}>{f.q}</button>
                    ))}
                  </div>
                </details>
                {aiEnabled && (
                  <form className="help-ask" onSubmit={ask}>
                    <label htmlFor="help-q" className="sr-only">質問</label>
                    <textarea
                      id="help-q"
                      data-autofocus
                      rows={2}
                      maxLength={800}
                      value={q}
                      onChange={e => setQ(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask(); }}
                      placeholder="例：休みの日を予約表に入れるには？"
                    />
                    {busy ? (
                      <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>止める</button>
                    ) : (
                      <button type="submit" className="btn primary" disabled={!q.trim()}>送る</button>
                    )}
                  </form>
                )}
                <div className="help-foot">
                  <span className="hint" style={{ margin: 0 }}>解決しないときは</span>
                  <button type="button" className="btn sm" onClick={toContact} data-autofocus={aiEnabled ? undefined : true}>問い合わせを送る</button>
                </div>
              </div>
            )}

            {tab === "contact" && (
              <div className="help-body" role="tabpanel">
                <p className="help-policy">返事は<b>{REPLY_BY}</b>に、{email} へお送りします。昼間はお返事できません。使い方の質問は「質問する」のほうが早く解決します。</p>
                <form className="stack" onSubmit={send} noValidate>
                  <div className="field">
                    <label htmlFor="help-cat">種類</label>
                    <select id="help-cat" data-autofocus value={category} onChange={e => setCategory(e.target.value)}>
                      {INQUIRY_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="help-body">内容</label>
                    <textarea id="help-body" rows={5} maxLength={4000} value={body} onChange={e => setBody(e.target.value)} placeholder={PLACEHOLDER[category]} />
                  </div>
                  {category === "down" && <p className="hint" style={{ margin: 0 }}>「使えない（急ぎ）」は、受け付けるとすぐ運営者に知らせが届きます。お返事は夜になることがあります。</p>}
                  {turns.length > 0 && (
                    <label className="help-check"><input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} />「質問する」のやりとりも一緒に送る</label>
                  )}
                  <p className="hint" style={{ margin: 0 }}>お客様の本名や電話番号は書かないでください。</p>
                  {cErr && <p className="err" role="alert" style={{ margin: 0 }}>{cErr}</p>}
                  <div className="row" style={{ marginTop: 0 }}>
                    <button className="btn primary" type="submit" disabled={sending}>{sending ? "送っています…" : "送る"}</button>
                  </div>
                  {cNote && <p className="help-ok" role="status">{cNote}</p>}
                </form>

                <h3 className="h3" style={{ margin: "18px 0 6px" }}>送った問い合わせ</h3>
                {listErr && <p className="err">{listErr}</p>}
                {list === null && !listErr && <p className="hint">読み込んでいます…</p>}
                {list && list.length === 0 && <p className="hint">まだありません。</p>}
                {list && list.length > 0 && (
                  <ul className="help-list">
                    {list.map(it => (
                      <li key={it.id}>
                        <div className="help-li-head">
                          <span className={`pill ${it.status === "done" ? "later" : "soon"}`}>{it.status === "done" ? (it.reply ? "返事あり" : "対応済み") : "受付済み"}</span>
                          <span className="hint" style={{ margin: 0 }}>{categoryLabel(it.category)}・{fmt(it.createdAt)}</span>
                        </div>
                        <p className="help-li-body">{it.body}</p>
                        {it.reply && (
                          <div className="help-reply">
                            <span className="hint" style={{ margin: 0 }}>返事{it.repliedAt ? `（${fmt(it.repliedAt)}）` : ""}</span>
                            <p style={{ margin: "4px 0 0" }}>{it.reply}</p>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="hint"><a href="/support">サポートについて</a></p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
