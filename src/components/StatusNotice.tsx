"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * アプリのいちばん上に出す知らせ。
 * - 運営者が出した「お知らせ」（メンテナンス・障害など）
 * - サーバーにつながらないとき（自動で復旧を待ち、20秒ごとに確かめ直す）
 * - オフラインのとき
 * 画面の通信がうまくいかないと、app.js などから "salon:net" が飛んできます。
 */

type Ann = { text: string; level: "info" | "warn"; at: number };

export default function StatusNotice() {
  const [ann, setAnn] = useState<Ann | null>(null);
  const [down, setDown] = useState(false);
  const [offline, setOffline] = useState(false);
  const [back, setBack] = useState(false);
  const [hidden, setHidden] = useState<number | null>(null);
  const downRef = useRef(false);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (busy.current) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setOffline(true);
      return;
    }
    busy.current = true;
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch("/api/status", { cache: "no-store", signal: ctl.signal });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d || !d.ok) throw new Error("down");
      setAnn(d.announcement || null);
      setOffline(false);
      if (downRef.current) {
        downRef.current = false;
        setDown(false);
        setBack(true);
        setTimeout(() => setBack(false), 5000);
      }
    } catch {
      if (navigator.onLine === false) setOffline(true);
      else {
        downRef.current = true;
        setDown(true);
      }
    } finally {
      clearTimeout(t);
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    try {
      const v = Number(localStorage.getItem("salon-ann-hidden") || 0);
      if (v) setHidden(v);
    } catch { /* 使えなくてもよい */ }
    void check();
    const slow = setInterval(() => { if (!downRef.current) void check(); }, 5 * 60 * 1000);
    const fast = setInterval(() => { if (downRef.current) void check(); }, 20 * 1000);
    const onVis = () => { if (document.visibilityState === "visible") void check(); };
    const onNet = (e: Event) => { if ((e as CustomEvent<{ ok?: boolean }>).detail?.ok === false) void check(); };
    const onOff = () => setOffline(true);
    const onOn = () => { setOffline(false); void check(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("salon:net", onNet);
    window.addEventListener("offline", onOff);
    window.addEventListener("online", onOn);
    return () => {
      clearInterval(slow);
      clearInterval(fast);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("salon:net", onNet);
      window.removeEventListener("offline", onOff);
      window.removeEventListener("online", onOn);
    };
  }, [check]);

  const hideAnn = () => {
    if (!ann) return;
    setHidden(ann.at);
    try { localStorage.setItem("salon-ann-hidden", String(ann.at)); } catch { /* 使えなくてもよい */ }
  };
  const showAnn = ann && !(ann.level === "info" && hidden === ann.at);

  if (!offline && !down && !back && !showAnn) return null;
  return (
    <div className="notice-wrap" role="status" aria-live="polite">
      {offline && <p className="notice warn">オフラインです。つながると、また保存できるようになります。</p>}
      {!offline && down && (
        <p className="notice down">
          <span>サーバーにつながりません。自動で復旧を待っています。入力中の内容はそのままにして、数分たってから保存し直してください。</span>
          <button type="button" className="btn sm" onClick={() => void check()}>確かめる</button>
        </p>
      )}
      {!offline && back && <p className="notice ok">つながりました。保存できなかったものは、もう一度保存してください。</p>}
      {showAnn && ann && (
        <p className={`notice ${ann.level === "warn" ? "warn" : "info"}`}>
          <span><b>お知らせ</b>　{ann.text}</span>
          {ann.level === "info" && <button type="button" className="btn ghost sm" onClick={hideAnn}>閉じる</button>}
        </p>
      )}
    </div>
  );
}
