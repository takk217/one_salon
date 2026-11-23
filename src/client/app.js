/* eslint-disable */
// サロン投稿・カルテ帳 の画面（モックから移植した素のJavaScript）。
// サーバーとのやりとりは末尾の「サーバーとの通信」にまとめてあります。
let started = false;
export function start() {
if (started) return;
started = true;
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* ---------- 日付 ---------- */
const WD = ["日", "月", "火", "水", "木", "金", "土"];
const pad = n => String(n).padStart(2, "0");
const toStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function parse(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d) ? null : d;
}
const todayStr = () => toStr(new Date());
function addDays(s, n) { const d = parse(s); d.setDate(d.getDate() + n); return toStr(d); }
function diffDays(a, b) {
  const A = parse(a), B = parse(b);
  return Math.round((Date.UTC(B.getFullYear(), B.getMonth(), B.getDate()) - Date.UTC(A.getFullYear(), A.getMonth(), A.getDate())) / 86400000);
}
const md = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const wd = s => WD[parse(s).getDay()];
const mdw = s => `${md(s)}(${wd(s)})`;
const ymdw = s => `${parse(s).getFullYear()}/${md(s)}(${wd(s)})`;
function fmtTime(ms) { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }

/* ---------- 来店周期 ---------- */
function cycle(visits, today) {
  const ds = [...new Set((visits || []).map(v => v.date).filter(d => parse(d)))].sort();
  const n = ds.length;
  const res = { count: (visits || []).length, n, last: ds[n - 1] || null, avg: null, next: null, until: null };
  if (n < 2) return res;
  const gaps = [];
  for (let i = 1; i < n; i++) gaps.push(diffDays(ds[i - 1], ds[i]));
  const rec = gaps.slice(-5);
  res.avg = Math.max(1, Math.round(rec.reduce((a, b) => a + b, 0) / rec.length));
  res.next = addDays(res.last, res.avg);
  res.until = diffDays(today, res.next);
  return res;
}
function status(cy) {
  if (!cy.count) return { k: "few", t: "来店記録なし" };
  if (cy.avg == null) return { k: "few", t: "来店1回" };
  if (cy.until < 0) return { k: "late", t: `目安を${-cy.until}日過ぎ` };
  if (cy.until === 0) return { k: "soon", t: "今日が目安" };
  if (cy.until <= 7) return { k: "soon", t: `あと${cy.until}日` };
  return { k: "later", t: `あと${cy.until}日` };
}
const RANK = { late: 0, soon: 1, later: 2, few: 3 };

/* ---------- 状態 ---------- */
const S = { mode: "db", loading: true, signedIn: true, canMine: true, me: null, memberNames: [], col: null, settingsRef: null, sample: null, downloads: null, sampleOff: false,
  customers: [], sel: null, renaming: false, aiBusy: null, profCtl: null, profStatus: "", profFor: null, lastSet: "" };
const P = { type: "slots", staff: "", days: [], shop: "", msg: "ご予約はDM・LINEからお気軽にどうぞ", theme: "rose", size: "portrait", blob: null,
  nail: { img: null, file: null, name: "", point: "", price: "" },
  topic: { preset: "", label: "", head: "", body: "", when: "", motif: "dots" } };

function banner(msg) { const b = $("#banner"); b.textContent = msg || ""; b.hidden = !msg; }
const aiOk = () => !!S.sample && !S.sampleOff;
const aiReal = () => aiOk() && S.signedIn;
const aiCan = () => aiReal();
const NO_AI = "AIの下書きは、いま使えません（サーバーにAPIキーが設定されていません）。";
const OFF_CODES = ["not_configured", "not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"];
function aiErr(e) {
  const c = e && e.code;
  if (c === "not_configured") return NO_AI;
  if (c === "bad_api_key") return "AIのAPIキーが正しくないか、使えない状態です。サーバーの設定（ANTHROPIC_API_KEY）を確認してください。";
  if (OFF_CODES.includes(c)) return "AIを使えません。";
  if (c === "daily_limit") return "今日のAIの利用回数の上限に達しました。明日また使えます。";
  if (c === "rate_limited") return "AIが混み合っています。少し時間をおいて、もう一度押してください。";
  if (c === "session_expired") return "ログインが切れました。もう一度ログインしてください。";
  if (c === "refused") return "この内容は扱えませんでした。入力を見直してください。";
  if (c === "invalid_json") return "答えの形がくずれました。もう一度押してください。";
  if (c === "prompt_too_large") return "入力が長すぎます。短くしてください。";
  if (c === "image_rejected") return "この写真は使えません。JPEGかPNGの写真にしてください。";
  if (c === "unavailable") return "サーバーにつながりません。通信を確認してください。";
  if (c === "cancelled") return "止めました。";
  return "うまくいきませんでした。もう一度押してください。";
}
function dbErr(e) {
  if (e && e.userMessage) return e.userMessage;
  const c = e && e.code;
  if (c === "quota_exceeded") return "保存できる量の上限に達しました。古い記録を削除してください。";
  if (c === "forbidden") return "この操作はオーナーだけができます。";
  if (c === "session_expired") return "ログインが切れました。もう一度ログインしてください。";
  return "保存できませんでした。通信を確認して、もう一度押してください。";
}
function disableAiIf(e) { if (e && OFF_CODES.includes(e.code)) { S.sampleOff = true; updateAiUI(); renderDetail(); } }
const asStr = v => (v == null ? "" : String(v).trim());
const asList = (v, max) => (Array.isArray(v) ? v : v ? [v] : []).map(x => asStr(x)).filter(Boolean).slice(0, max);
const vid = () => "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ========== 投稿画像 ========== */
const EXAMPLE = [
  { state: "open", slots: "11:00 15:30" }, { state: "open", slots: "10:00 13:00 17:30" },
  { state: "full", slots: "" }, { state: "off", slots: "" }, { state: "open", slots: "14:00" },
  { state: "open", slots: "10:00 12:30 16:00" }, { state: "open", slots: "18:00" }
];
const SIZES = { portrait: [1080, 1350], square: [1080, 1080], story: [1080, 1920] };
const THEMES = {
  rose:  { accentInk: "#FFFFFF", bg: "#F4EAE7", ink: "#2E2433", sub: "#6B5A63", accent: "#A3445E", pill: "#FFFFFF", pillInk: "#A3445E", line: "#E3CDD2", sat: "#3F6296", sun: "#A3445E", nails: ["#C98B98", "#E8A9B6", "#A3445E", "#EED9DC", "#FFFFFF"] },
  milk:  { accentInk: "#FFFFFF", bg: "#EFE5DC", ink: "#3F322C", sub: "#6E5D53", accent: "#8C6A55", pill: "#FBF7F5", pillInk: "#7A5A46", line: "#DCCDBF", sat: "#4B6385", sun: "#9A4F3E", nails: ["#C9A38A", "#E6CDB9", "#8C6A55", "#F6ECE3", "#FFFFFF"] },
  night: { accentInk: "#2E2433", bg: "#2E2433", ink: "#FBF7F5", sub: "#D9C9CF", accent: "#E8A9B6", pill: "#43364A", pillInk: "#F7DDE3", line: "#4A3C50", sat: "#A8C1EA", sun: "#F0A8B8", nails: ["#C98B98", "#E8A9B6", "#A3445E", "#EED9DC", "#6B5470"] }
};
const DISPLAY = '"Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif';
const BODY = '"Noto Sans JP","Hiragino Sans",sans-serif';
const cv = document.createElement("canvas");
let drawTimer = null, drawSeq = 0, imgURL = null;

function normalize(s) { return (s || "").replace(/[０-９：]/g, ch => (ch === "：" ? ":" : String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))); }
function parseSlots(s) { return normalize(s).split(/[\s,、，・/]+/).map(x => x.trim()).filter(Boolean).slice(0, 8); }

function renderDays() {
  const wrap = $("#days");
  wrap.textContent = "";
  for (const d of P.days) {
    const k = d.date, w = wd(k);
    const sel = h("select", { id: "st-" + k },
      h("option", { value: "open" }, "空きあり"), h("option", { value: "full" }, "満席"), h("option", { value: "off" }, "お休み"));
    sel.value = d.state;
    const inp = h("input", { id: "sl-" + k, type: "text", placeholder: "例：10:00 14:30", value: d.slots, disabled: d.state !== "open" });
    sel.addEventListener("change", () => { d.state = sel.value; inp.disabled = d.state !== "open"; scheduleDraw(); });
    inp.addEventListener("input", () => { d.slots = inp.value; scheduleDraw(); });
    wrap.append(h("div", { class: "day" },
      h("div", { class: "dlabel" }, h("span", { class: "dmd", text: md(k) }), h("span", { class: "dwd" + (w === "土" ? " sat" : w === "日" ? " sun" : ""), text: w })),
      h("label", { class: "sr-only", for: "st-" + k, text: mdw(k) + "の状態" }), sel,
      h("label", { class: "sr-only", for: "sl-" + k, text: mdw(k) + "の空き時間" }), inp));
  }
}
function setToBounds() { const f = $("#from").value; if (parse(f)) { $("#to").min = f; $("#to").max = addDays(f, 6); } }
function applyRange() {
  const f = $("#from").value, t = $("#to").value, err = $("#range-err");
  if (!parse(f) || !parse(t)) { err.textContent = "日付を選んでください。"; return; }
  const n = diffDays(f, t);
  if (n < 0) { err.textContent = "「いつまで」は「いつから」と同じ日か、それより後の日にしてください。"; return; }
  if (n > 6) { err.textContent = `選べるのは最大7日分です。「いつまで」を${mdw(addDays(f, 6))}までにしてください。`; return; }
  err.textContent = "";
  const old = new Map(P.days.map(d => [d.date, d]));
  P.days = [];
  for (let i = 0; i <= n; i++) { const ds = addDays(f, i); P.days.push(old.get(ds) || { date: ds, state: "open", slots: "" }); }
  renderDays();
  scheduleDraw();
}
function scheduleDraw() { clearTimeout(drawTimer); drawTimer = setTimeout(draw, 160); }

async function loadFonts(text) {
  if (!document.fonts || !document.fonts.load) return;
  const t = text || "あ";
  try {
    await Promise.race([
      Promise.all([`700 40px "Zen Maru Gothic"`, `700 40px "Noto Sans JP"`, `500 40px "Noto Sans JP"`].map(f => document.fonts.load(f, t))),
      new Promise(r => setTimeout(r, 2500))
    ]);
  } catch (e) {}
}
function rr(x, X, Y, w, hh, r) {
  const [a, b, c, d] = r;
  x.beginPath();
  x.moveTo(X + a, Y); x.lineTo(X + w - b, Y); x.quadraticCurveTo(X + w, Y, X + w, Y + b);
  x.lineTo(X + w, Y + hh - c); x.quadraticCurveTo(X + w, Y + hh, X + w - c, Y + hh);
  x.lineTo(X + d, Y + hh); x.quadraticCurveTo(X, Y + hh, X, Y + hh - d);
  x.lineTo(X, Y + a); x.quadraticCurveTo(X, Y, X + a, Y);
  x.closePath();
}
function wrapLines(x, text, maxW, maxLines) {
  const out = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const ch of para) {
      const t = line + ch;
      if (x.measureText(t).width > maxW && line) { out.push(line); line = ch; } else line = t;
    }
    out.push(line);
  }
  if (out.length <= maxLines) return out;
  const kept = out.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && x.measureText(last + "…").width > maxW) last = last.slice(0, -1);
  kept[maxLines - 1] = last + "…";
  return kept;
}
const GOOD_BREAK = "、。！？!?をにのはがでとへもや・ 　）」』";
const NO_START = "ー、。！？!?っゃゅょァィゥェォッャュョ）」』";
function headline(x, text, maxW, maxLines) {
  if (x.measureText(text).width <= maxW) return [text];
  const chars = [...text];
  let best = null;
  for (let i = 1; i < chars.length; i++) {
    const a = chars.slice(0, i).join(""), b = chars.slice(i).join("");
    const wa = x.measureText(a).width, wb = x.measureText(b).width;
    if (wa > maxW || wb > maxW || NO_START.includes(chars[i])) continue;
    const score = Math.abs(wa - wb) + (GOOD_BREAK.includes(chars[i - 1]) ? 0 : 400);
    if (!best || score < best.score) best = { score, lines: [a, b] };
  }
  return best ? best.lines : wrapLines(x, text, maxW, maxLines);
}
function fit(x, t, maxW) { if (x.measureText(t).width <= maxW) return t; let s = t; while (s && x.measureText(s + "…").width > maxW) s = s.slice(0, -1); return s + "…"; }
function layoutRows(x, days, W, M, s) {
  const L = { dateW: Math.round(250 * s), pf: Math.round(38 * s), ph: Math.round(68 * s), px: Math.round(24 * s),
    gap: Math.round(14 * s), lgap: Math.round(12 * s), pad: Math.round(20 * s), df: Math.round(50 * s) };
  L.x0 = M + L.dateW; L.maxW = W - M - L.x0;
  x.font = `700 ${L.pf}px ${BODY}`;
  L.total = 0;
  L.rows = days.map(d => {
    const lines = [[]];
    if (d.state === "open") {
      let cur = 0;
      for (const t of parseSlots(d.slots)) {
        const w = Math.min(L.maxW, x.measureText(t).width + L.px * 2);
        if (cur > 0 && cur + L.gap + w > L.maxW) { lines.push([]); cur = 0; }
        lines[lines.length - 1].push({ t, w });
        cur += (cur > 0 ? L.gap : 0) + w;
      }
    }
    const n = lines.length;
    const hgt = Math.max(n * L.ph + (n - 1) * L.lgap, L.df * 1.3) + L.pad * 2;
    L.total += hgt;
    return { d, lines, hgt };
  });
  return L;
}

function drawMark(x, X, Y, T, k) {
  [52, 70, 80, 70, 52].forEach((v, i) => {
    const hh = v * k;
    x.fillStyle = T.nails[i];
    rr(x, X + i * 38 * k, Y + 80 * k - hh, 28 * k, hh, [14 * k, 14 * k, 6 * k, 6 * k]);
    x.fill();
  });
}
function footerLines(x, W, M) {
  const msg = P.msg.trim();
  if (!msg) return { lines: [], h: 0 };
  x.font = `500 34px ${BODY}`;
  const lines = wrapLines(x, msg, W - 2 * M, 2);
  return { lines, h: lines.length * 50 + 36 };
}
function drawFooter(x, W, H, M, T, F) {
  if (!F.lines.length) return;
  x.textAlign = "left"; x.textBaseline = "alphabetic";
  x.font = `500 34px ${BODY}`; x.fillStyle = T.ink;
  let fy = H - M - F.h + 36 + 34;
  for (const l of F.lines) { x.fillText(l, M, fy); fy += 50; }
}

/* 予約表 */
function drawSlots(x, W, H, T) {
  const days = P.days;
  if (!days.length) return;
  const shop = shopLine();
  const first = days[0].date, last = days[days.length - 1].date;
  const title = days.length === 1 ? mdw(first) : `${mdw(first)} 〜 ${mdw(last)}`;
  const M = 84;
  let y = M;
  drawMark(x, M, y, T, 1);
  y += 80 + 48;
  x.textAlign = "left"; x.textBaseline = "alphabetic";
  x.fillStyle = T.accent; x.font = `700 34px ${BODY}`;
  x.fillText("空き状況のお知らせ", M, y + 30); y += 30 + 30;
  let ts = 78;
  x.font = `700 ${ts}px ${DISPLAY}`;
  while (x.measureText(title).width > W - 2 * M && ts > 40) { ts -= 2; x.font = `700 ${ts}px ${DISPLAY}`; }
  x.fillStyle = T.ink; x.fillText(title, M, y + ts * 0.88); y += ts + 16;
  if (shop) { x.font = `500 34px ${BODY}`; x.fillStyle = T.sub; x.fillText(fit(x, shop, W - 2 * M), M, y + 32); y += 34 + 12; }
  y += 22;
  x.fillStyle = T.accent; x.fillRect(M, y, 120, 6);
  y += 6 + 26;

  const F = footerLines(x, W, M);
  const top = y, avail = H - M - F.h - top;
  let s = 1, L = layoutRows(x, days, W, M, s);
  for (let k = 0; k < 5; k++) {
    const ns = Math.max(0.5, Math.min(1.15, s * avail / L.total));
    if (Math.abs(ns - s) < 0.01) break;
    s = ns; L = layoutRows(x, days, W, M, s);
  }
  while (L.total > avail && s > 0.5) { s -= 0.03; L = layoutRows(x, days, W, M, s); }
  const ex = Math.min(Math.max(0, (avail - L.total) / days.length), 60);

  let ry = top;
  x.textBaseline = "middle";
  L.rows.forEach((r, i) => {
    const rh = r.hgt + ex, cy = ry + rh / 2, k = r.d.date, w = wd(k);
    x.textAlign = "left";
    x.font = `700 ${L.df}px ${DISPLAY}`; x.fillStyle = T.ink;
    const mt = md(k); x.fillText(mt, M, cy);
    const mw = x.measureText(mt).width;
    x.font = `700 ${Math.round(L.df * 0.6)}px ${BODY}`;
    x.fillStyle = w === "土" ? T.sat : w === "日" ? T.sun : T.sub;
    x.fillText(w, M + mw + Math.round(12 * s), cy + 2 * s);
    x.font = `700 ${L.pf}px ${BODY}`;
    if (r.d.state === "open" && r.lines[0].length) {
      const n = r.lines.length;
      let ly = cy - (n * L.ph + (n - 1) * L.lgap) / 2;
      for (const line of r.lines) {
        let lx = L.x0;
        for (const p of line) {
          x.fillStyle = T.pill; rr(x, lx, ly, p.w, L.ph, [L.ph / 2, L.ph / 2, L.ph / 2, L.ph / 2]); x.fill();
          x.fillStyle = T.pillInk; x.textAlign = "center";
          x.fillText(fit(x, p.t, p.w - L.px * 2), lx + p.w / 2, ly + L.ph / 2 + 1);
          lx += p.w + L.gap;
        }
        ly += L.ph + L.lgap;
      }
    } else if (r.d.state === "full") {
      const w2 = x.measureText("満席").width + L.px * 2, lw = Math.max(2, Math.round(3 * s));
      x.strokeStyle = T.sub; x.lineWidth = lw;
      const ph = L.ph - lw;
      rr(x, L.x0 + lw / 2, cy - ph / 2, w2 - lw, ph, [ph / 2, ph / 2, ph / 2, ph / 2]); x.stroke();
      x.fillStyle = T.sub; x.textAlign = "center"; x.fillText("満席", L.x0 + w2 / 2, cy + 1);
    } else {
      x.fillStyle = T.sub; x.textAlign = "left";
      x.fillText(r.d.state === "off" ? "お休み" : "—", L.x0 + Math.round(8 * s), cy + 1);
    }
    if (i < L.rows.length - 1) { x.fillStyle = T.line; x.fillRect(M, ry + rh - 1, W - 2 * M, 2); }
    ry += rh;
  });
  drawFooter(x, W, H, M, T, F);
}

/* ネイル写真 */
function drawCover(x, img, X, Y, w, h) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.max(w / iw, h / ih), sw = w / s, sh = h / s;
  x.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, X, Y, w, h);
}
function drawNail(x, W, H, T) {
  const n = P.nail, M = 72, CW = W - 2 * M;
  const eyebrow = shopLine() || "ネイルデザイン";
  const name = n.name.trim(), point = n.point.trim(), price = n.price.trim();
  const F = footerLines(x, W, M);
  let ts = 64, tl = [], pl = [];
  const measure = withPoint => {
    ts = 64; x.font = `700 ${ts}px ${DISPLAY}`;
    tl = name ? headline(x, name, CW, 2) : [];
    while (tl.length > 1 && ts > 48) { ts -= 4; x.font = `700 ${ts}px ${DISPLAY}`; tl = headline(x, name, CW, 2); }
    x.font = `500 34px ${BODY}`;
    pl = withPoint && point ? wrapLines(x, point, CW, 2) : [];
    return 34 + 20 + tl.length * Math.round(ts * 1.25) + (pl.length ? 10 + pl.length * 48 : 0) + F.h;
  };
  let photoH = H - 2 * M - measure(true) - 40;
  if (photoH < H * 0.45) photoH = H - 2 * M - measure(false) - 40;
  photoH = Math.max(photoH, Math.round(H * 0.35));

  x.save();
  rr(x, M, M, CW, photoH, [32, 32, 32, 32]); x.clip();
  if (n.img) drawCover(x, n.img, M, M, CW, photoH);
  else {
    x.fillStyle = T.pill; x.fillRect(M, M, CW, photoH);
    drawMark(x, W / 2 - 90, M + photoH / 2 - 100, T, 1);
    x.fillStyle = T.sub; x.font = `700 36px ${BODY}`; x.textAlign = "center"; x.textBaseline = "alphabetic";
    x.fillText("ここに施術の写真が入ります", W / 2, M + photoH / 2 + 40);
  }
  x.restore();

  let y = M + photoH + 40;
  x.textAlign = "left"; x.textBaseline = "alphabetic";
  let priceW = 0;
  if (price) { x.font = `700 34px ${BODY}`; priceW = Math.min(CW / 2, x.measureText(price).width + 48); }
  x.font = `700 30px ${BODY}`; x.fillStyle = T.accent;
  x.fillText(fit(x, eyebrow, CW - priceW - 24), M, y + 30);
  if (price) {
    const ph = 60;
    x.fillStyle = T.accent; rr(x, W - M - priceW, y + 16 - ph / 2, priceW, ph, [30, 30, 30, 30]); x.fill();
    x.fillStyle = T.accentInk; x.font = `700 34px ${BODY}`; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(fit(x, price, priceW - 32), W - M - priceW / 2, y + 17);
    x.textAlign = "left"; x.textBaseline = "alphabetic";
  }
  y += 34 + 20;
  x.font = `700 ${ts}px ${DISPLAY}`; x.fillStyle = T.ink;
  for (const l of tl) { x.fillText(l, M, y + ts * 0.9); y += Math.round(ts * 1.25); }
  if (pl.length) {
    y += 10; x.font = `500 34px ${BODY}`; x.fillStyle = T.sub;
    for (const l of pl) { x.fillText(l, M, y + 34); y += 48; }
  }
  drawFooter(x, W, H, M, T, F);
}

/* 季節・時事 */
function rand(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shape(x, kind, cx, cy, r) {
  x.beginPath();
  if (kind === "stars") {
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r; x.lineTo(cx + rad * Math.cos(a), cy + rad * Math.sin(a)); }
  } else if (kind === "hearts") {
    const s = r / 1.1;
    x.moveTo(cx, cy + s * 0.9);
    x.bezierCurveTo(cx - s * 1.6, cy - s * 0.1, cx - s * 0.7, cy - s * 1.3, cx, cy - s * 0.45);
    x.bezierCurveTo(cx + s * 0.7, cy - s * 1.3, cx + s * 1.6, cy - s * 0.1, cx, cy + s * 0.9);
  } else if (kind === "drops") {
    x.moveTo(cx, cy - r * 1.2);
    x.bezierCurveTo(cx + r * 0.9, cy - r * 0.1, cx + r * 0.9, cy + r, cx, cy + r);
    x.bezierCurveTo(cx - r * 0.9, cy + r, cx - r * 0.9, cy - r * 0.1, cx, cy - r * 1.2);
  } else x.arc(cx, cy, r, 0, Math.PI * 2);
  x.closePath(); x.fill();
}
function drawTopic(x, W, H, T) {
  const t = P.topic, M = 84, CW = W - 2 * M, pad = 64, IW = CW - 2 * pad;
  const label = t.label.trim(), head = t.head.trim() || "見出しを入れてください", body = t.body.trim(), when = t.when.trim();
  const shop = shopLine();
  const F = footerLines(x, W, M);
  const top = M + 80 + 48, bottom = H - M - F.h - (F.h ? 12 : 0);
  let hs = 96, hl = [], bl = [], wl = [], cardH = 0;
  const measure = (hMax, bMax) => {
    hs = hMax; x.font = `700 ${hs}px ${DISPLAY}`; hl = headline(x, head, IW, 3);
    while (hl.length > 2 && hs > 56) { hs -= 4; x.font = `700 ${hs}px ${DISPLAY}`; hl = headline(x, head, IW, 3); }
    x.font = `500 38px ${BODY}`; bl = body ? wrapLines(x, body, IW, bMax) : [];
    x.font = `700 38px ${BODY}`; wl = when ? wrapLines(x, when, IW - 28, 2) : [];
    cardH = pad + (label ? 60 : 0) + hl.length * Math.round(hs * 1.22) + (bl.length ? 24 + bl.length * 58 : 0) + (wl.length ? 30 + wl.length * 56 : 0) + pad;
  };
  measure(96, 4);
  if (cardH > bottom - top) measure(80, 3);
  if (cardH > bottom - top) measure(64, 2);
  const cardY = top + Math.max(0, (bottom - top - cardH) / 2);

  const R = rand(head.length * 131 + label.length * 17 + 7);
  const cols = [T.nails[0], T.nails[1], T.nails[2], T.accent];
  const zones = [];
  if (cardY - M > 90) zones.push([Math.max(W * 0.55, M + 200), M, W - M, cardY - 20]);
  if (bottom - (cardY + cardH) > 70) zones.push([M, cardY + cardH + 20, W - M, bottom - 10]);
  zones.push([10, cardY + 30, M - 12, cardY + cardH - 30], [W - M + 12, cardY + 30, W - 10, cardY + cardH - 30]);
  x.globalAlpha = 0.85;
  for (const [x0, y0, x1, y1] of zones) {
    if (x1 <= x0 || y1 <= y0) continue;
    const count = Math.min(12, Math.max(2, Math.round((x1 - x0) * (y1 - y0) / 24000)));
    for (let i = 0; i < count; i++) {
      const r = Math.min(8 + R() * 18, (x1 - x0) / 2, (y1 - y0) / 2);
      x.fillStyle = cols[Math.floor(R() * cols.length)];
      shape(x, t.motif, x0 + r + R() * Math.max(0, x1 - x0 - 2 * r), y0 + r + R() * Math.max(0, y1 - y0 - 2 * r), r);
    }
  }
  x.globalAlpha = 1;

  drawMark(x, M, M, T, 1);
  if (shop) {
    x.font = `700 34px ${BODY}`; x.fillStyle = T.ink; x.textAlign = "left"; x.textBaseline = "middle";
    x.fillText(fit(x, shop, W - 2 * M - 204), M + 204, M + 50);
  }

  x.fillStyle = T.pill; rr(x, M, cardY, CW, cardH, [40, 40, 40, 40]); x.fill();
  const X = M + pad;
  let y = cardY + pad;
  x.textAlign = "left"; x.textBaseline = "alphabetic";
  if (label) { x.font = `700 32px ${BODY}`; x.fillStyle = T.accent; x.fillText(fit(x, label, IW), X, y + 30); y += 60; }
  x.font = `700 ${hs}px ${DISPLAY}`; x.fillStyle = t.head.trim() ? T.ink : T.sub;
  for (const l of hl) { x.fillText(l, X, y + hs * 0.9); y += Math.round(hs * 1.22); }
  if (bl.length) { y += 24; x.font = `500 38px ${BODY}`; x.fillStyle = T.ink; for (const l of bl) { x.fillText(l, X, y + 40); y += 58; } }
  if (wl.length) {
    y += 30;
    x.fillStyle = T.accent; x.fillRect(X, y + 8, 8, wl.length * 56 - 14);
    x.font = `700 38px ${BODY}`; x.fillStyle = T.ink;
    for (const l of wl) { x.fillText(l, X + 28, y + 40); y += 56; }
  }
  drawFooter(x, W, H, M, T, F);
}

function fontText() {
  const t = P.topic, n = P.nail;
  return "空き状況のお知らせ満席お休み—…0123456789:/()〜¥,.ネイルデザインここに施術の写真が入ります見出しを入れてくださいサンプル画像（イラスト）" + WD.join("") +
    P.shop + P.staff + "担当：｜オーナー" + P.msg + P.days.map(d => d.slots).join("") + n.name + n.point + n.price + t.label + t.head + t.body + t.when;
}
async function draw() {
  const seq = ++drawSeq;
  const [W, H] = SIZES[P.size] || SIZES.portrait;
  const T = THEMES[P.theme] || THEMES.rose;
  await loadFonts(fontText());
  if (seq !== drawSeq) return;
  cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  x.fillStyle = T.bg; x.fillRect(0, 0, W, H);
  if (P.type === "nail") drawNail(x, W, H, T);
  else if (P.type === "topic") drawTopic(x, W, H, T);
  else drawSlots(x, W, H, T);
  $("#sizetag").textContent = `${W}×${H}`;
  renderHome();
  cv.toBlob(b => {
    if (seq !== drawSeq || !b) return;
    P.blob = b;
    if (imgURL) URL.revokeObjectURL(imgURL);
    imgURL = URL.createObjectURL(b);
    $("#pimg").src = imgURL;
    const hi = $("#h-img"); if (hi) hi.src = imgURL;
  }, "image/png");
}

/* 投稿文のプロンプト */
const COMMON_RULES = [
  "- 施術の効果を言い切らない。",
  "- 親しみやすく、150〜300字。絵文字は3個まで。",
  "- 最後に改行して、ハッシュタグを8個前後。",
  "- 投稿文だけを返す。前置きや説明は書かない。"
];
function captionPrompt(withImage) {
  const head = [`お店の名前：${P.shop.trim() || "（未記入）"}`, `ひとこと：${P.msg.trim() || "（なし）"}`];
  if (P.staff) head.push(`担当者：${P.staff}（投稿文の中で、担当として一度だけふれる）`);
  if (P.type === "nail") {
    const n = P.nail;
    return [
      "あなたはネイルサロンのInstagram担当です。施術したネイルのデザインを紹介する投稿文を、日本語で書いてください。",
      "", ...head,
      `デザイン名：${n.name.trim() || "（未記入）"}`,
      `ポイント：${n.point.trim() || "（なし）"}`,
      `料金：${n.price.trim() || "（書かない）"}`,
      withImage ? "添付の写真は、実際に施術したネイルです。写真から読み取れる色や雰囲気も使ってください。写っていないことは書かない。" : "",
      "", "ルール：",
      "- 料金は上の値をそのまま使う。「（書かない）」なら料金にふれない。",
      "- 割引・特典・キャンペーンは書かない。",
      ...COMMON_RULES
    ].join("\n");
  }
  if (P.type === "topic") {
    const t = P.topic;
    return [
      "あなたはネイルサロンのInstagram担当です。次の内容で、季節やお知らせの投稿文を日本語で書いてください。",
      "", ...head,
      `ラベル：${t.label.trim() || "（なし）"}`,
      `見出し：${t.head.trim() || "（なし）"}`,
      `本文：${t.body.trim() || "（なし）"}`,
      `日付・期間：${t.when.trim() || "（なし）"}`,
      "", "ルール：",
      "- 日付・期間・営業日は上のとおりに書く。足したり変えたりしない。",
      "- 料金・割引・特典は書かない。",
      ...COMMON_RULES
    ].join("\n");
  }
  const lines = P.days.map(d => {
    const v = d.state === "full" ? "満席" : d.state === "off" ? "お休み" : (parseSlots(d.slots).join("、") || "時間は未記入");
    return `${mdw(d.date)}：${v}`;
  });
  return [
    "あなたはネイルサロンのInstagram担当です。次の空き状況を知らせる投稿文を、日本語で書いてください。",
    "", ...head, "空き状況：", ...lines,
    "", "ルール：",
    "- 日付・曜日・時間は、上の空き状況のとおりに書く。足したり変えたりしない。",
    "- 料金・割引・特典・キャンペーンは書かない。",
    ...COMMON_RULES
  ].join("\n");
}
function ideasPrompt() {
  return [
    `今日は${todayStr()}です。ネイルサロンのInstagramに載せる「季節・時事」の投稿アイデアを3つ出してください。`,
    "ルール：",
    "- 今日から2〜4週間のあいだの季節・行事・暮らしの話題にする。",
    "- 実在の事件・事故・人物・政治の話題は扱わない。",
    "- 料金・割引・特典は書かない。施術の効果を言い切らない。",
    "次のJSON配列だけを返す：",
    '[{"label":"ラベル（8字以内）","head":"見出し（16字以内）","body":"本文（60字以内、2文まで）","motif":"dots・stars・hearts・dropsのどれか1つ"}]'
  ].join("\n");
}

/* 種類の切り替えと設定 */
const TYPES = ["slots", "nail", "topic"];
const CAP_HINT = {
  slots: "日付と時間は上の入力どおりに書かせます。料金や割引は自分で足してください。",
  nail: "料金は入れた値だけを使い、効果を言い切る表現はさせません。写真があれば、Claudeが写真も見て書きます。",
  topic: "日付や営業日は入力どおりに書かせます。料金や割引は自分で足してください。"
};
const FILE_PREFIX = { slots: "空き状況", nail: "ネイル", topic: "お知らせ" };
const PRESETS = [
  { id: "free", name: "お知らせ（自由に書く）", label: "お知らせ", head: "", body: "", motif: "dots" },
  { id: "newyear", name: "年末年始の営業", label: "お知らせ", head: "年末年始の営業について", body: "今年も大変お世話になりました。年末年始の営業日は下記のとおりです。", motif: "stars" },
  { id: "xmas", name: "クリスマス", label: "クリスマスネイル", head: "冬のきらめきを指先に", body: "赤やゴールドから、さりげないデザインまでご用意しています。", motif: "stars" },
  { id: "valentine", name: "バレンタイン", label: "バレンタイン", head: "チョコレートカラーの季節", body: "ハートのワンポイントや深いブラウンで、手元から気分を上げませんか。", motif: "hearts" },
  { id: "spring", name: "新生活・春", label: "春のデザイン", head: "新生活に、やさしい手元を", body: "オフィスでも浮かない、春のニュアンスカラーをご用意しています。", motif: "dots" },
  { id: "rainy", name: "梅雨", label: "梅雨のデザイン", head: "雨の日も、手元は晴れやかに", body: "透け感のある色やしずくのアートで、梅雨どきも楽しく。", motif: "drops" },
  { id: "summer", name: "夏・フット", label: "夏のフット", head: "サンダルの季節です", body: "足元も夏らしく。フットネイルのご予約も受け付けています。", motif: "drops" },
  { id: "halloween", name: "ハロウィン", label: "ハロウィン", head: "大人のハロウィンネイル", body: "さりげなく楽しめる、落ち着いた色のハロウィンデザインです。", motif: "stars" },
  { id: "winter", name: "冬のケア", label: "冬のケア", head: "乾燥の季節の指先ケア", body: "冬は指先が乾燥しやすい季節です。ケアメニューもお気軽にご相談ください。", motif: "dots" }
];
const MONTH_PRESET = { 1: "winter", 2: "valentine", 3: "spring", 4: "spring", 5: "free", 6: "rainy", 7: "summer", 8: "summer", 9: "free", 10: "halloween", 11: "xmas", 12: "newyear" };

function setType(v, save) {
  P.type = TYPES.includes(v) ? v : "slots";
  const r = $("#pt-" + P.type); if (r) r.checked = true;
  $("#pc-slots").hidden = P.type !== "slots";
  $("#pc-nail").hidden = P.type !== "nail";
  $("#pc-topic").hidden = P.type !== "topic";
  $("#cap-hint").textContent = CAP_HINT[P.type];
  $("#save-note").textContent = "";
  scheduleDraw();
  if (save) saveSettings();
}
function syncTopicInputs() {
  const t = P.topic;
  $("#t-preset").value = t.preset; $("#t-label").value = t.label; $("#t-head").value = t.head;
  $("#t-body").value = t.body; $("#t-when").value = t.when; $("#t-motif").value = t.motif;
}
function applyPreset(id) {
  const p = PRESETS.find(q => q.id === id) || PRESETS[0];
  Object.assign(P.topic, { preset: p.id, label: p.label, head: p.head, body: p.body, motif: p.motif });
  syncTopicInputs();
  scheduleDraw();
}
function fillTopic(o) {
  Object.assign(P.topic, { label: o.label || P.topic.label, head: o.head, body: o.body, motif: o.motif });
  syncTopicInputs();
  scheduleDraw();
}

function setRadio(v) { const r = document.querySelector(`input[name="theme"][value="${v}"]`); if (r) r.checked = true; }
function applySettings(d) {
  if (typeof d.shop === "string") P.shop = d.shop.slice(0, 40);
  if (typeof d.msg === "string") P.msg = d.msg.slice(0, 60);
  if (THEMES[d.theme]) P.theme = d.theme;
  if (SIZES[d.size]) P.size = d.size;
  if (typeof d.staff === "string") { P.staff = d.staff.slice(0, 30); refreshStaffOptions(); }
  $("#shop").value = P.shop; $("#msg").value = P.msg; setRadio(P.theme); $("#size").value = P.size;
  if (TYPES.includes(d.type)) setType(d.type, false);
  scheduleDraw();
}
let setTimer = null, setQ = Promise.resolve();
const settingsBody = () => ({ shop: P.shop, msg: P.msg, theme: P.theme, size: P.size, type: P.type, staff: P.staff });
function saveSettings() {
  clearTimeout(setTimer);
  setTimer = setTimeout(() => {
    if (S.mode !== "db" || !S.settingsRef) return;
    const body = settingsBody();
    const json = JSON.stringify(body);
    if (json === S.lastSet) return;
    S.lastSet = json;
    setQ = setQ.then(() => S.settingsRef.set(body)).catch(() => {});
  }, 900);
}

function initPost() {
  const f = todayStr();
  $("#from").value = f; $("#to").value = addDays(f, 6); setToBounds();
  P.days = EXAMPLE.map((e, i) => ({ date: addDays(f, i), state: e.state, slots: e.slots }));
  renderDays();
  $("#shop").value = P.shop; $("#msg").value = P.msg; setRadio(P.theme); $("#size").value = P.size;

  $("#t-preset").append(...PRESETS.map(p => h("option", { value: p.id }, p.name)));
  applyPreset(MONTH_PRESET[new Date().getMonth() + 1] || "free");
  setType("slots", false);

  document.querySelectorAll('input[name="ptype"]').forEach(r => r.addEventListener("change", () => { if (r.checked) setType(r.value, true); }));
  $("#from").addEventListener("change", () => {
    const fv = $("#from").value;
    if (!parse(fv)) { $("#range-err").textContent = "日付を選んでください。"; return; }
    $("#to").value = addDays(fv, Math.min(Math.max(P.days.length - 1, 0), 6));
    setToBounds(); applyRange();
  });
  $("#to").addEventListener("change", applyRange);
  $("#shop").addEventListener("input", e => { P.shop = e.target.value; scheduleDraw(); saveSettings(); });
  $("#msg").addEventListener("input", e => { P.msg = e.target.value; scheduleDraw(); saveSettings(); });
  document.querySelectorAll('input[name="theme"]').forEach(r => r.addEventListener("change", () => { if (r.checked) { P.theme = r.value; scheduleDraw(); saveSettings(); } }));
  $("#size").addEventListener("change", e => { P.size = e.target.value; scheduleDraw(); saveSettings(); });

  $("#n-photo").addEventListener("change", e => {
    const file = e.target.files && e.target.files[0], err = $("#n-err");
    err.textContent = "";
    if (!file) return;
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      if (P.nail.url) URL.revokeObjectURL(P.nail.url);
      Object.assign(P.nail, { img, file, url });
      scheduleDraw();
    };
    img.onerror = () => { URL.revokeObjectURL(url); err.textContent = "この写真は読み込めませんでした。JPEGかPNGの写真を選んでください。"; };
    img.src = url;
  });
  ["name", "point", "price"].forEach(k => $("#n-" + k).addEventListener("input", e => { P.nail[k] = e.target.value; scheduleDraw(); }));

  $("#t-preset").addEventListener("change", e => applyPreset(e.target.value));
  [["label", "t-label"], ["head", "t-head"], ["body", "t-body"], ["when", "t-when"]].forEach(([k, id]) =>
    $("#" + id).addEventListener("input", e => { P.topic[k] = e.target.value; scheduleDraw(); }));
  $("#t-motif").addEventListener("change", e => { P.topic.motif = e.target.value; scheduleDraw(); });
  $("#t-ideas").addEventListener("click", async () => {
    const note = $("#t-note"), list = $("#t-idea-list"), btn = $("#t-ideas");
    if (!aiReal()) { note.textContent = NO_AI; return; }
    btn.disabled = true; note.textContent = "Claudeが考えています…"; list.textContent = "";
    try {
      const r = await S.sample.json(ideasPrompt(), { modelTier: "quick", cache: false });
      const arr = (Array.isArray(r) ? r : []).slice(0, 3).map(o => ({
        label: asStr(o && o.label).slice(0, 16), head: asStr(o && o.head).slice(0, 24), body: asStr(o && o.body).slice(0, 90),
        motif: ["dots", "stars", "hearts", "drops"].includes(o && o.motif) ? o.motif : "dots"
      })).filter(o => o.head);
      if (!arr.length) note.textContent = "ネタが出ませんでした。もう一度押してください。";
      else {
        note.textContent = "使いたいネタを押すと、下の欄に入ります。";
        for (const o of arr) list.append(h("button", { class: "idea", type: "button", onclick: () => fillTopic(o) }, h("b", { text: o.head }), h("span", { text: o.body })));
      }
    } catch (e) {
      disableAiIf(e);
      note.textContent = aiErr(e);
    }
    finally { btn.disabled = !aiCan(); }
  });

  $("#save-img").addEventListener("click", async () => {
    const note = $("#save-note");
    if (!P.blob) { note.textContent = "画像を作っています。少し待ってから、もう一度押してください。"; return; }
    if (!S.downloads) { note.textContent = "画像を長押し（パソコンは右クリック）して保存してください。"; return; }
    note.textContent = "";
    const day = P.type === "slots" && P.days.length ? P.days[0].date : todayStr();
    try {
      const r = await S.downloads.save({ filename: `${FILE_PREFIX[P.type]}_${day}.png`, data: P.blob });
      note.textContent = r && r.status === "shared" ? "共有しました。" : "保存しました。";
    } catch (e) {
      const c = e && e.code;
      note.textContent = c === "declined" ? "" : c === "rate_limited" ? "少し待ってから、もう一度押してください。" : "保存できませんでした。画像を長押し（パソコンは右クリック）して保存してください。";
    }
  });

  let capCtl = null;
  $("#cap-stop").addEventListener("click", () => capCtl && capCtl.abort());
  $("#cap-btn").addEventListener("click", async () => {
    const note = $("#cap-note"), ta = $("#caption"), btn = $("#cap-btn"), stop = $("#cap-stop");
    if (P.type === "slots" && $("#range-err").textContent) { note.textContent = "先に期間を直してください。"; return; }
    if (!aiReal()) { note.textContent = NO_AI + "自分で書いてください。"; return; }
    let images;
    if (P.type === "nail" && P.nail.file) {
      try {
        const lim = await S.sample.limits();
        const f = P.nail.file;
        if (lim && lim.images && lim.images.mediaTypes.includes(f.type) && f.size <= lim.images.maxInputBytes) images = [f];
      } catch (e) {}
    }
    const before = ta.value;
    capCtl = new AbortController();
    btn.disabled = true; stop.hidden = false; note.textContent = "Claudeが考えています…";
    try {
      const opts = { modelTier: "quick", cache: false, signal: capCtl.signal, onText: ({ text }) => { ta.value = text; note.textContent = "書いています…"; } };
      if (images) opts.images = images;
      const { truncated } = await S.sample(captionPrompt(!!images), opts);
      note.textContent = truncated ? "途中で切れました。もう一度押すか、自分で足してください。" : "下書きができました。読んで直してから使ってください。";
    } catch (e) {
      if (e && e.code === "refused") ta.value = before; else if (e && e.text) ta.value = e.text;
      note.textContent = aiErr(e);
      disableAiIf(e);
    } finally {
      btn.disabled = !aiCan(); stop.hidden = true; capCtl = null;
    }
  });
  $("#cap-copy").addEventListener("click", () => copyText($("#caption").value, $("#cap-note")));

  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", scheduleDraw);
  draw();
}

async function copyText(t, noteEl) {
  if (!t.trim()) { if (noteEl) noteEl.textContent = "コピーする文章がありません。"; return false; }
  try { await navigator.clipboard.writeText(t); if (noteEl) noteEl.textContent = "コピーしました。"; return true; }
  catch (e) { if (noteEl) noteEl.textContent = "コピーできませんでした。文章を選んでコピーしてください。"; return false; }
}
function copyBtn(text) {
  const b = h("button", { class: "btn ghost sm", type: "button" }, "コピー");
  b.addEventListener("click", async () => {
    const ok = await copyText(text, null);
    b.textContent = ok ? "コピーしました" : "コピーできませんでした";
    setTimeout(() => { b.textContent = "コピー"; }, 2000);
  });
  return b;
}

/* ========== カルテ ========== */
const getCust = id => { const c = S.customers.find(x => x.id === id); return c ? JSON.parse(JSON.stringify(c)) : null; };
function sorted() {
  const t = todayStr();
  return S.customers.map(c => ({ c, cy: cycle(c.visits, t) })).sort((a, b) => {
    const ra = RANK[status(a.cy).k], rb = RANK[status(b.cy).k];
    if (ra !== rb) return ra - rb;
    if (ra <= 2) return a.cy.until - b.cy.until;
    return (b.cy.last || "").localeCompare(a.cy.last || "") || (a.c.name || "").localeCompare(b.c.name || "", "ja");
  });
}
const wq = {};
function queueWrite(id, fn) { const p = (wq[id] || Promise.resolve()).then(fn); wq[id] = p.catch(() => {}); return p; }
function clean(c) {
  return {
    name: String(c.name || "").slice(0, 30),
    staff: String(c.staff || "").slice(0, 30),
    visits: (c.visits || []).map(v => ({ id: v.id, date: v.date, staff: String(v.staff || "").slice(0, 30), menu: v.menu || "", memo: v.memo || "", summary: v.summary || null })),
    profile: c.profile || null,
    createdAt: c.createdAt || Date.now(),
    updatedAt: Date.now()
  };
}
function upsertLocal(c) { const i = S.customers.findIndex(x => x.id === c.id); if (i >= 0) S.customers[i] = c; else S.customers.push(c); }
async function saveCustomer(c) {
  const body = clean(c);
  upsertLocal({ id: c.id, ...body });
  renderKarte();
  if (S.mode !== "db") return;
  await queueWrite(c.id, () => S.col.doc(c.id).set(body));
}
async function removeCustomer(id) {
  S.customers = S.customers.filter(x => x.id !== id);
  if (S.sel === id) { S.sel = null; $("#karte").classList.remove("has-sel"); }
  renderKarte();
  if (S.mode !== "db") return;
  await queueWrite(id, () => S.col.doc(id).delete());
}
const newId = () => (S.col ? S.col.doc().id : "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));

function resetForm() {
  const t = todayStr();
  $("#v-date").value = t; $("#v-date").max = t;
  $("#v-menu").value = ""; $("#v-memo").value = "";
  $("#v-err").textContent = ""; $("#v-status").textContent = "";
  setVisitStaffDefault();
}
function select(id) {
  if (S.sel !== id) { S.renaming = false; resetForm(); }
  S.sel = id;
  setVisitStaffDefault();
  $("#karte").classList.toggle("has-sel", !!id);
  renderKarte();
  if (id && window.matchMedia("(max-width: 860px)").matches) window.scrollTo(0, 0);
}
function autoSelect() {
  if (S.sel || !S.customers.length) return;
  if (!window.matchMedia("(min-width: 861px)").matches) return;
  S.sel = sorted()[0].c.id;
  resetForm();
  $("#karte").classList.add("has-sel");
}

async function addCustomer(name, base) {
  const err = $("#add-err");
  err.textContent = "";
  name = (name || "").trim();
  if (!name) { err.textContent = "呼び名を入れてください。"; return; }
  if (S.loading) { err.textContent = "読み込み中です。少し待ってから、もう一度押してください。"; return; }
  const c = Object.assign({ visits: [], profile: null }, base || {}, { id: newId(), name, createdAt: Date.now() });
  try {
    const p = saveCustomer(c);
    $("#new-name").value = "";
    select(c.id);
    await p;
  } catch (e) { err.textContent = dbErr(e); }
}
function sampleCustomers() {
  const t = todayStr(), now = Date.now();
  const V = (n, menu, memo, likes, topics, next, nailNote) =>
    ({ id: vid(), date: addDays(t, n), menu, memo, summary: { likes, topics, next, nailNote: nailNote || "" } });
  const list = [
    { name: "みさき様", profile: null, visits: [
      V(-91, "ワンカラー（ピンクベージュ）", "保育士さん。仕事柄、長さは短め必須でストーンは付けられない。夏休みに実家の広島へ帰省する予定。", ["短めの長さ", "ピンクベージュ", "パーツなし"], ["保育士の仕事", "夏休みに広島へ帰省"], "短くても映える、ニュアンス系のワンカラーを提案する", "長さは短め必須。パーツは付けない"),
      V(-70, "ワンカラー（くすみオレンジ）", "帰省は楽しかった。お好み焼きを食べ比べた話。秋っぽい色に挑戦したい。職場で色を褒められたそう。", ["秋らしい色", "くすみ系"], ["広島でお好み焼きの食べ比べ", "職場で色を褒められた"], "もう少し深めのボルドーを提案する"),
      V(-48, "ワンカラー（ボルドー）＋ラメ", "運動会の準備で忙しい。ボルドーは似合うと言われて満足そう。次はラメを少し足したい。", ["ボルドー", "控えめなラメ"], ["運動会の準備で忙しい"], "ラメを根元に少しだけ入れるデザインを提案する"),
      V(-27, "グラデーション（ボルドー×ラメ）", "運動会が無事に終わってほっとしていた。12月に園のクリスマス会がある。年末は友だちと忘年会。", ["ボルドーのグラデーション", "ラメ"], ["運動会が終わった", "12月にクリスマス会", "年末に忘年会"], "クリスマスに合わせて、短めでも映える赤系を提案する", "長さは短め必須")] },
    { name: "Y・K様", visits: [
      V(-82, "マグネットネイル（ネイビー）", "IT企業で営業。商談が多いので派手すぎないものがいい。来月、大阪の展示会に出る。猫を2匹飼っている。", ["上品なマグネット", "落ち着いた色"], ["営業職で商談が多い", "来月に展示会", "猫を2匹飼っている"], "仕事でも使える、マグネットの色違いを提案する"),
      V(-54, "マグネットネイル（グレージュ）", "展示会は大成功だったらしい。猫の写真を見せてもらった（むぎとこむぎ）。グレージュはオフィスで浮かなくて良いとのこと。", ["グレージュ", "オフィスで浮かない色"], ["展示会が大成功", "猫のむぎとこむぎ"], "季節に合わせて、ブラウン系のマグネットを提案する"),
      V(-26, "マグネットネイル（ブラウン）＋ワンポイント", "年末に台湾旅行へ行く予定。ゴールドのワンポイントが気に入った。次は旅行に合わせて少し華やかにしたい。", ["ブラウンのマグネット", "ゴールドのワンポイント"], ["年末に台湾旅行"], "旅行に合わせて、華やかさを少し足したデザインを提案する", "右手中指の先が欠けやすい")],
      profile: { trend: "仕事でも浮かない、落ち着いた色のマグネットが定番。ゴールドなどの小さなアクセントは好み。", topics: ["年末の台湾旅行の計画", "猫のむぎとこむぎ", "展示会のその後"], proposal: "台湾旅行に合わせて、ブラウンやグレージュにゴールドを少し多めに使ったデザインを提案する。", greeting: "Y・K様、いつもありがとうございます。前回から、そろそろ1か月になりますね。台湾旅行に向けて少し華やかなマグネットもご用意できますので、ご都合のよい日があれば教えてください。", madeAt: now, basedOn: 3 } },
    { name: "あやの様", profile: null, visits: [
      V(-132, "フットジェル（ミントグリーン）", "夏はサンダルが多いのでフットも。大学生。来月、サークルの合宿がある。", ["夏らしいミントグリーン"], ["サークルの合宿"], "ハンドとフットのセットを提案する"),
      V(-97, "ハンド＋フット（ミント×ホワイト）", "合宿は海で楽しかった。ハンドとフットでおそろいにしたのが気に入っていた。就活がそろそろ始まるので、秋からは控えめにするかも。", ["ハンドとフットのおそろい", "ミント×ホワイト"], ["サークル合宿で海へ", "就活が始まる"], "就活中でも使える、肌なじみのいい色を提案する"),
      V(-62, "ケア＋クリアジェル", "インターンが始まるので、ケアとクリアだけ。爪の形をきれいにしたいとのこと。甘皮が乾燥しやすい。", ["自然なツヤ", "きれいな爪の形"], ["インターンが始まった"], "休日だけ楽しめるデザインも提案する", "甘皮が乾燥しやすい。オイルをおすすめした"),
      V(-30, "クリアジェル＋ワンポイントアート", "インターン先はネイルにゆるくて、ワンポイントならOKになった。好きなアーティストのライブが来月ある。", ["さりげないワンポイント"], ["インターン先はネイルにゆるい", "来月、好きなアーティストのライブ"], "ライブに合わせて、推しの色を入れたデザインを提案する", "甘皮の乾燥はやや改善")] },
    { name: "R様", profile: null, visits: [
      V(-157, "フットジェル（レッド）", "ヨガの先生。素足になることが多いので、フットはいつもきれいにしておきたい。ハンドは仕事柄しない。", ["フットは明るい色", "赤"], ["ヨガの先生をしている"], "季節ごとにフットの色を変える提案をする", "ハンドはしない。フットのみ"),
      V(-115, "フットジェル（コーラル）", "夏のヨガイベントで屋外レッスンがある。コーラルが日焼けした肌に合うと喜んでいた。", ["コーラル", "日焼けした肌に合う色"], ["夏のヨガイベントで屋外レッスン"], "秋はテラコッタ系を提案する"),
      V(-73, "フットジェル（テラコッタ）", "イベントは大盛況だった。秋から新しいクラスを担当する。テラコッタは落ち着いていて好き。", ["テラコッタ", "落ち着いた色"], ["ヨガイベントが大盛況", "新しいクラスを担当"], "冬はボルドーなど深い色を提案する"),
      V(-31, "フットジェル（ボルドー）＋ラメ", "新しいクラスは朝のクラスで、早起きがつらいと笑っていた。冬でもスタジオでは素足なので、フットは続けたい。", ["ボルドー", "ラメ"], ["朝のクラスを担当", "早起きがつらい"], "年末年始に合わせて、華やかなフットを提案する", "かかとのケアも希望あり")] },
    { name: "ちひろ様", profile: null, visits: [
      V(-49, "ワンカラー（ベージュ）", "近所に引っ越してきたばかり。前のサロンが遠くなったので来てくれた。シンプル派。", ["シンプル", "ベージュ"], ["近所に引っ越してきた"], "シンプルな中に、少しだけ季節感を入れる提案をする"),
      V(-28, "ワンカラー（モカ）＋細ライン", "近くのおすすめのパン屋さんを教えた。細いラインのデザインが気に入った。在宅ワークなので、手元がよく目に入るらしい。", ["モカ", "細いライン"], ["近所のパン屋さん", "在宅ワーク"], "ラインの色を変えて、冬らしいデザインを提案する"),
      V(-7, "ワンカラー（グレージュ）＋ゴールドライン", "教えたパン屋さんに行って、おいしかったとのこと。年末に実家の北海道へ帰る。寒いところでも乾燥しにくいケアを聞かれた。", ["グレージュ", "ゴールドのライン"], ["教えたパン屋さんに行った", "年末に北海道へ帰省"], "帰省前に、冬らしい色とケアの組み合わせを提案する", "乾燥対策のケアを聞かれた")] },
    { name: "T・M様", profile: null, visits: [
      V(-4, "ワンカラー（ピンク）＋ストーン", "ホットペッパーから初来店。前のサロンでは2週間で浮いてきたのが不満だったそう。来月が誕生日なので、次はお祝いっぽくしたい。", ["ピンク", "ストーン"], ["前のサロンでは浮きやすかった", "来月が誕生日"], "誕生日に合わせて、お祝いらしいデザインを提案する", "前のサロンで2週間で浮いた。持ちを確認する")] },
    { name: "まい様", visits: [
      V(-193, "ワンカラー（ラベンダー）", "初夏らしい色にしたい。週末はよくキャンプに行く。", ["ラベンダー", "初夏らしい色"], ["週末はキャンプ"], "キャンプでも映える明るい色を提案する"),
      V(-158, "ワンカラー（イエロー）＋ホワイトライン", "キャンプで焚き火をした話。イエローは元気が出ると気に入っていた。", ["イエロー", "ホワイトのライン"], ["キャンプで焚き火"], "夏休み前に、さらに夏らしいデザインを提案する"),
      V(-123, "ニュアンスアート（ブルー系）", "来月から仕事が忙しくなるかもと言っていた。夏の間に海にも行きたいとのこと。", ["ブルー系のニュアンス"], ["仕事が忙しくなるかも", "夏は海に行きたい"], "忙しくても手入れしやすいデザインを提案する")],
      profile: { trend: "季節感のある明るい色が好き。ラインやニュアンスなど、軽いアートも楽しむ。", topics: ["キャンプの近況", "夏に海へ行けたか", "仕事の忙しさ"], proposal: "久しぶりなので、手入れしやすいワンカラーから提案する。", greeting: "まい様、ご無沙汰しております。夏はキャンプや海に行けましたか？お仕事がお忙しいと伺っていたので、お手入れしやすいデザインもご用意しています。また気が向いたときに、お顔を見せてくださいね。", madeAt: now, basedOn: 3 } },
    { name: "S様", profile: null, visits: [
      V(-79, "ワンカラー（ホワイト）", "3か月後に結婚式を挙げる。それまでに爪を整えたい。爪が薄めで、折れやすいのが悩み。", ["ホワイト", "清楚な雰囲気"], ["3か月後に結婚式"], "結婚式までの爪の育て方を相談しながら進める", "爪が薄めで折れやすい。長さは控えめに"),
      V(-49, "ワンカラー（ミルキーピンク）", "ドレスが決まった（Aラインで背中が開いたデザイン）。ブーケは白とグリーン。爪は少し伸びてきた。", ["ミルキーピンク"], ["ドレスはAライン", "ブーケは白とグリーン"], "ドレスとブーケに合わせたブライダルデザインを3案用意する", "爪が少し伸びてきた"),
      V(-19, "ブライダル試作（パール＋レース）", "試作を見て、パールは少なめが好みとのこと。前撮りが来週。式の1週間前に本番のネイルを入れたい。", ["パール少なめ", "レース"], ["前撮りが来週", "式の1週間前に本番ネイル"], "前撮りに合わせて、パール少なめの本番デザインを決める", "本番は式の1週間前に予約する")] }
  ];
  for (const c of list) { const p = SAMPLE_PROF[c.name]; if (!c.profile && p) c.profile = Object.assign({}, p, { topics: p.topics.slice(), madeAt: now, basedOn: c.visits.length }); }
  return list;
}
let addingSamples = false;
async function addSamples() {
  const err = $("#add-err");
  err.textContent = "";
  if (S.loading) { err.textContent = "読み込み中です。少し待ってから、もう一度押してください。"; return; }
  if (addingSamples) return;
  const have = new Set(S.customers.map(c => c.name));
  const list = sampleCustomers().filter(c => !have.has(c.name));
  const names = staffNames();
  for (const c of list) { const who = names.includes(DEMO_ASSIGN[c.name]) ? DEMO_ASSIGN[c.name] : OWNER; c.staff = who; for (const v of c.visits) v.staff = who; }
  if (!list.length) { err.textContent = "サンプルのお客様はもう入っています。"; return; }
  addingSamples = true;
  document.querySelectorAll(".add-samples").forEach(b => { b.disabled = true; });
  try {
    for (const c of list) await saveCustomer(Object.assign({ id: newId(), createdAt: Date.now() }, c));
    if (!S.sel) { autoSelect(); renderKarte(); }
  } catch (e) { err.textContent = dbErr(e); }
  addingSamples = false;
  document.querySelectorAll(".add-samples").forEach(b => { b.disabled = false; });
}

function delBtn(label, fn) {
  const b = h("button", { class: "btn ghost sm danger", type: "button" }, label);
  let armed = false, tm = null;
  b.addEventListener("click", () => {
    if (!armed) { armed = true; b.textContent = "もう一度押すと削除"; tm = setTimeout(() => { armed = false; b.textContent = label; }, 4000); return; }
    clearTimeout(tm);
    fn();
  });
  return b;
}
function stat(label, value, sub, pill) {
  return h("div", { class: "stat" },
    h("div", { class: "sl", text: label }), h("div", { class: "sv", text: value }),
    pill ? h("span", { class: "pill " + pill.k, text: pill.t }) : null,
    sub ? h("div", { class: "ss", text: sub }) : null);
}
const prow = (label, node) => h("div", { class: "prow" }, h("dt", { text: label }), h("dd", null, node));
const chips = arr => (arr && arr.length ? h("div", { class: "chips" }, arr.map(t => h("span", { class: "chip", text: t }))) : h("span", { text: "—" }));
const line = (l, t) => h("div", null, h("b", { text: l }), h("span", { text: t }));

function renderList() {
  const q = ($("#search").value || "").trim().toLowerCase();
  document.querySelectorAll(".add-samples").forEach(b => { b.hidden = S.role !== "admin"; });
  const all = sorted(), ul = $("#clist");
  ul.textContent = "";
  $("#tile-all").textContent = String(all.length);
  $("#tile-soon").textContent = String(all.filter(o => { const k = status(o.cy).k; return k === "soon" || k === "late"; }).length);
  if (S.loading) { ul.append(h("li", { class: "hint", text: "読み込み中…" })); $("#cempty").hidden = true; return; }
  const sf = $("#cust-filter").value;
  const shown = all.filter(o => (!q || (o.c.name || "").toLowerCase().includes(q)) && (!sf || (o.c.staff || "") === sf));
  for (const o of shown) {
    const st = status(o.cy);
    const sub = o.cy.last ? `最終 ${mdw(o.cy.last)}${o.cy.avg ? `・周期 ${o.cy.avg}日` : ""}${o.c.staff ? `・担当 ${o.c.staff}` : ""}` : (o.c.staff ? `担当 ${o.c.staff}・` : "") + "まだ来店記録がありません";
    ul.append(h("li", null, h("button", { class: "ci", type: "button", "aria-current": o.c.id === S.sel ? "true" : null, onclick: () => select(o.c.id) },
      h("span", { class: "cn", text: o.c.name || "（名前なし）" }), h("span", { class: "pill " + st.k, text: st.t }), h("span", { class: "cs", text: sub }))));
  }
  if (all.length && !shown.length) ul.append(h("li", { class: "hint", text: "見つかりませんでした。" }));
  $("#cempty").hidden = all.length > 0;
}

function renderDetail() {
  const c = S.customers.find(x => x.id === S.sel);
  $("#d-none").hidden = !!c;
  $("#d-main").hidden = !c;
  if (!c) return;
  const visits = c.visits || [];
  const cy = cycle(visits, todayStr()), st = status(cy);

  const head = $("#d-head");
  head.textContent = "";
  if (S.renaming) {
    const inp = h("input", { type: "text", id: "rn", value: c.name || "", maxlength: "30" });
    const err = h("p", { class: "err", role: "alert" });
    const save = () => {
      const v = inp.value.trim();
      if (!v) { err.textContent = "呼び名を入れてください。"; return; }
      const cc = getCust(c.id); cc.name = v; S.renaming = false;
      saveCustomer(cc).catch(e => { $("#v-err").textContent = dbErr(e); });
    };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") save(); });
    head.append(h("div", { class: "rename" }, h("label", { for: "rn", class: "sr-only", text: "呼び名" }), inp,
      h("button", { class: "btn primary sm", type: "button", onclick: save }, "保存"),
      h("button", { class: "btn ghost sm", type: "button", onclick: () => { S.renaming = false; renderDetail(); } }, "やめる")), err);
    inp.focus();
  } else {
    head.append(h("div", { class: "dhead" }, h("h2", { text: c.name || "（名前なし）" }),
      h("div", { class: "row" },
        h("button", { class: "btn ghost sm", type: "button", onclick: () => { S.renaming = true; renderDetail(); } }, "名前を変える"),
        delBtn("このお客様を削除", () => removeCustomer(c.id).catch(e => banner(dbErr(e)))))));
  }
  head.append(custStaffField(c));

  const stats = $("#d-stats");
  stats.textContent = "";
  stats.append(
    stat("来店回数", `${cy.count}回`, cy.last ? `最終 ${mdw(cy.last)}` : "まだ記録がありません"),
    stat("平均の周期", cy.avg ? `${cy.avg}日` : "—", cy.avg ? `直近${Math.min(cy.n - 1, 5)}回の間隔から` : "2回目の来店から計算します"),
    stat("次回の目安", cy.next ? mdw(cy.next) : "—", cy.next ? null : "周期がわかると出ます", cy.next ? st : null));

  const pc = $("#d-profile");
  pc.textContent = "";
  const p = c.profile, busy = S.aiBusy === "profile";
  const btn = h("button", { class: "btn primary", type: "button", disabled: !visits.length || !!S.aiBusy || !aiCan() }, busy ? "まとめています…" : p ? "まとめを作り直す" : "まとめを作る");
  btn.addEventListener("click", () => makeProfile(c.id));
  pc.append(h("h3", { class: "h3", text: "このお客様のまとめ" }),
    h("p", { class: "hint", style: "margin-top:0", text: "これまでの来店記録と周期から、次の来店前に読むまとめをClaudeが作ります。" }),
    h("div", { class: "row" }, btn,
      busy ? h("button", { class: "btn ghost", type: "button", onclick: () => S.profCtl && S.profCtl.abort() }, "止める") : null,
      h("span", { class: "hint", role: "status", text: S.profFor === c.id ? S.profStatus : "" })));
  if (!visits.length) pc.append(h("p", { class: "hint", text: "来店を1回以上記録すると作れます。" }));
  else if (!aiCan() && !S.loading) pc.append(h("p", { class: "hint", text: NO_AI }));
  if (p) {
    if ((p.basedOn || 0) !== visits.length) pc.append(h("p", { class: "note", text: "このまとめの後に記録が変わっています。作り直すと最新になります。" }));
    pc.append(h("dl", { class: "plist" },
      prow("好みの傾向", h("span", { text: p.trend || "—" })),
      prow("次に話せる話題", chips(p.topics)),
      prow("次回の提案", h("span", { text: p.proposal || "—" })),
      p.greeting ? prow("来店前のLINE文例", h("div", null, h("div", { class: "greet", text: p.greeting }),
        h("div", { class: "row" }, copyBtn(p.greeting), h("span", { class: "hint", style: "margin:0", text: "送るのは、連絡に同意してくれたお客様だけにしてください。" })))) : null),
      h("p", { class: "hint", text: `${fmtTime(p.madeAt)} に作成` }));
  }

  const hist = $("#d-hist");
  hist.textContent = "";
  const vs = [...visits].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const card = h("div", { class: "card" }, h("h3", { class: "h3", text: `来店の記録（${vs.length}回）` }));
  if (!vs.length) card.append(h("p", { class: "hint", text: "まだ記録がありません。上のフォームから最初の来店を記録してください。" }));
  for (const v of vs) {
    const s = v.summary, body = h("div", { class: "vs" });
    if (s) {
      if (s.likes && s.likes.length) body.append(line("好み", s.likes.join("、")));
      if (s.topics && s.topics.length) body.append(line("話題", s.topics.join("、")));
      if (s.next) body.append(line("次回", s.next));
      if (s.nailNote) body.append(line("施術メモ", s.nailNote));
    } else if (v.memo) body.append(h("span", { class: "hint", style: "margin:0", text: "要約なし（会話メモのみ）" }));
    card.append(h("div", { class: "visit" },
      h("div", { class: "vh" },
        h("div", null, h("span", { class: "vd", text: parse(v.date) ? ymdw(v.date) : v.date }), v.menu ? h("span", { class: "vm", text: v.menu }) : null, v.staff ? h("span", { class: "vm", text: "担当：" + v.staff }) : null),
        delBtn("削除", () => { const cc = getCust(c.id); if (!cc) return; cc.visits = cc.visits.filter(x => x.id !== v.id); saveCustomer(cc).catch(e => banner(dbErr(e))); })),
      body,
      v.memo ? h("details", null, h("summary", null, "会話メモ（原文）"), h("p", { text: v.memo })) : null));
  }
  hist.append(card);

  const aiBtn = $("#v-ai");
  aiBtn.disabled = !!S.aiBusy || !aiCan();
  $("#v-plain").disabled = S.aiBusy === "visit";
}
function renderKarte() { renderList(); renderDetail(); renderHome(); }

function visitPrompt(menu, memo) {
  return [
    "あなたはネイルサロンのカルテ整理係です。セラピストが書いた会話メモを、次回の接客に役立つ形に整理してください。",
    `メニュー：${menu || "（未記入）"}`,
    "会話メモ：", '"""', memo.slice(0, 4000), '"""',
    "",
    "ルール：",
    "- メモに書いてあることだけを使う。推測で足さない。",
    "- 体調・アレルギー・病気などの健康のことと、住所・電話番号などの個人情報は書かない。",
    "- 料金や割引の約束は書かない。",
    "- 各項目は短い日本語で。当てはまるものがなければ空にする。",
    "次のJSONだけを返す：",
    '{"likes":["好み・デザインの希望（最大4つ）"],"topics":["話題・近況（最大4つ）"],"next":"次回に提案すること（1文）","nailNote":"爪や施術で気をつけること（1文）"}'
  ].join("\n");
}
function profilePrompt(c) {
  const cy = cycle(c.visits, todayStr());
  const recs = [...c.visits].sort((a, b) => (a.date || "").localeCompare(b.date || "")).slice(-12).map(v => {
    const s = v.summary || {};
    return [
      `- ${v.date} ${v.menu || ""}`,
      s.likes && s.likes.length ? `  好み：${s.likes.join("、")}` : null,
      s.topics && s.topics.length ? `  話題：${s.topics.join("、")}` : null,
      s.next ? `  次回：${s.next}` : null,
      s.nailNote ? `  施術メモ：${s.nailNote}` : null,
      v.memo ? `  会話メモ：${v.memo.slice(0, 400)}` : null
    ].filter(Boolean).join("\n");
  });
  return [
    "あなたはネイルサロンのカルテ整理係です。次のお客様の来店記録を読んで、次回の来店前にセラピストが読む「まとめ」を作ってください。",
    `呼び名：${c.name}`,
    `来店回数：${c.visits.length}回`,
    cy.avg ? `来店の周期：平均${cy.avg}日。最終来店 ${mdw(cy.last)}。次回の目安 ${mdw(cy.next)}。` : "来店の周期：まだ計算できません（来店1回）。",
    "来店記録（古い順）：", ...recs,
    "",
    "ルール：",
    "- 記録に書いてあることだけを使う。推測で足さない。",
    "- 体調・アレルギー・病気などの健康のことと、住所・電話番号などの個人情報は書かない。",
    "- 料金・割引・特典は書かない。",
    "- 短く、やさしい日本語で。",
    "次のJSONだけを返す：",
    '{"trend":"好みの傾向（1〜2文）","topics":["次に話せる話題（最大3つ）"],"proposal":"次回の提案（1文）","greeting":"次回の目安の少し前に送るLINEの文例（2〜3文。呼び名で呼びかけ、割引や売り込みはしない）"}'
  ].join("\n");
}

async function saveVisit(useAI) {
  const cid = S.sel, err = $("#v-err"), st = $("#v-status");
  err.textContent = ""; st.textContent = "";
  const date = $("#v-date").value, menu = $("#v-menu").value.trim(), memo = $("#v-memo").value.trim();
  if (!parse(date)) { err.textContent = "来店日を選んでください。"; return; }
  if (date > todayStr()) { err.textContent = "来店日に先の日付は選べません。"; return; }
  if (useAI && !memo) { err.textContent = "要約するには、会話メモを入れてください。"; return; }
  if (!menu && !memo) { err.textContent = "メニューか会話メモのどちらかを入れてください。"; return; }
  let summary = null;
  if (useAI && !aiReal()) { err.textContent = NO_AI + "「要約せずに保存」を使ってください。"; return; }
  if (useAI) {
    S.aiBusy = "visit"; renderDetail(); st.textContent = "Claudeが要約しています…";
    try {
      const r = await S.sample.json(visitPrompt(menu, memo), { modelTier: "quick" });
      summary = { likes: asList(r && r.likes, 4), topics: asList(r && r.topics, 4), next: asStr(r && r.next), nailNote: asStr(r && r.nailNote) };
    } catch (e) {
      S.aiBusy = null; st.textContent = "";
      disableAiIf(e);
      err.textContent = aiErr(e) + " 入力はそのまま残っています。「要約せずに保存」もできます。"; renderDetail(); return;
    }
    S.aiBusy = null;
  }
  const c = getCust(cid);
  if (!c) { err.textContent = "お客様が見つかりません。"; renderDetail(); return; }
  c.visits = c.visits || [];
  c.visits.push({ id: vid(), date, staff: $("#v-staff").value, menu, memo, summary });
  try {
    const p = saveCustomer(c);
    if (S.sel === cid) { $("#v-menu").value = ""; $("#v-memo").value = ""; $("#v-date").value = todayStr(); }
    st.textContent = summary ? "要約して保存しました。" : "保存しました。";
    await p;
  } catch (e) { err.textContent = dbErr(e); }
}

async function makeProfile(cid) {
  if (S.aiBusy) return;
  if (!aiReal()) return;
  const c = getCust(cid);
  if (!c || !(c.visits || []).length) return;
  S.aiBusy = "profile"; S.profFor = cid; S.profCtl = new AbortController();
  S.profStatus = "Claudeがまとめています…（30秒ほどかかることがあります）";
  renderDetail();
  let prof = null;
  try {
    const r = await S.sample.json(profilePrompt(c), { signal: S.profCtl.signal });
    prof = { trend: asStr(r && r.trend), topics: asList(r && r.topics, 3), proposal: asStr(r && r.proposal), greeting: asStr(r && r.greeting), madeAt: Date.now(), basedOn: c.visits.length };
  } catch (e) {
    S.profStatus = aiErr(e); disableAiIf(e);
  }
  S.aiBusy = null; S.profCtl = null;
  if (prof) {
    const c2 = getCust(cid);
    if (c2) {
      c2.profile = prof; S.profStatus = "まとめを作りました。";
      try { await saveCustomer(c2); } catch (e) { S.profStatus = dbErr(e); }
    }
  }
  renderDetail();
}

function updateAiUI() {
  const ok = aiCan();
  $("#cap-btn").disabled = !ok;
  if (!ok && !S.loading) $("#cap-note").textContent = NO_AI + "自分で書いてください。";
  $("#v-ai").disabled = !ok || !!S.aiBusy;
  $("#t-ideas").disabled = !ok;
  const tr = $("#tpl-run"); if (tr) tr.disabled = !ok;
  const tn = $("#tpl-note"); if (tn && !ok && !S.loading && !tn.textContent) tn.textContent = "Claudeが使えないときは「依頼文をコピー」で、ほかのAIに貼って使えます。";
}

/* ========== テンプレート（T0〜T22） ========== */
const T0_FIELDS = [
  ["name", "店名", "例：nail salon Lune"],
  ["place", "場所・最寄り駅", "例：三宮駅から徒歩5分"],
  ["hours", "営業時間・定休日", "例：10:00〜19:00、火曜定休"],
  ["style", "形態・ネイリストの人数", "例：自宅サロン、ネイリスト1名"],
  ["strength", "得意なデザイン・強み", "例：ニュアンス、ワンカラー、手書きアート"],
  ["customers", "主なお客様", "例：20〜40代の会社員。オフィスでも浮かないデザインの希望が多い"],
  ["menu", "主なメニューと料金", "例：ワンカラー 5,500円、定額アート 7,700円、オフ 1,100円"],
  ["booking", "予約方法", "例：ホットペッパービューティー、LINE公式、InstagramのDM"],
  ["tone", "文章のトーン", "例：丁寧で親しみやすく、絵文字は1投稿2個まで"],
  ["ng", "使わない言葉", "例：「爪が強くなる」など効果の断定、「地域No.1」など根拠のない言い切り"]
];
const CATS = [
  { id: "A", name: "集客・SNS" }, { id: "B", name: "予約・問い合わせ" }, { id: "C", name: "相談・デザイン" },
  { id: "D", name: "口コミ・リピート" }, { id: "E", name: "求人・スタッフ教育" }, { id: "F", name: "経営・事務" },
  { id: "G", name: "翻訳・経理・販促・調査" }
];
const F = (k, label, ph, type, extra) => Object.assign({ k, label, ph: ph || "", type: type || "text" }, extra || {});
const TPLS = [
  { id: "T1", cat: "A", name: "Instagramの投稿文", desc: "写真1枚から本文とタグ", image: "施術の写真（任意）",
    fields: [F("menu", "施術内容", "例：くすみピンクのマグネット、親指だけミラー"), F("target", "どんな人に届けたいか", "例：オフィスでも浮かない秋のデザインを探している人"), F("point", "伝えたいこと", "例：今月の定額デザイン 7,700円")],
    req: ["menu"], check: "料金と施術内容が実物と合っているか。写真は必ず実際の施術写真を使う。",
    build: (g, c) => `上のサロン基本情報をもとに、Instagramの投稿文を作ってください。
- 施術内容：${g("menu")}
- どんな人に届けたいか：${g("target")}
- 伝えたいこと：${g("point")}
${c.img ? "- 添付の写真は、実際に施術したネイルです。写真から読み取れる色や雰囲気も使ってください。写っていないことは書かない\n" : ""}条件：
- 1行目は、指を止めてもらえるひとことにする
- 本文は150〜250字。最後に予約方法を書く
- ハッシュタグは地域名とデザイン名を中心に10個まで
- 料金はこちらが書いた金額だけを使い、割引は書かない` },
  { id: "T2", cat: "A", name: "1週間の投稿計画", desc: "5本をまとめて下書き", tier: "default",
    fields: [F("period", "期間", "例：11/24〜11/30", "text", { def: () => `${md(todayStr())}〜${md(addDays(todayStr(), 6))}` }), F("photos", "使える写真", "例：①ワンカラー赤 ②フレンチ ③ミラーネイル ④サロンの内装 ⑤塗っている手元", "area"), F("topics", "その週の予定・話題", "例：クリスマス前、平日の昼に空きが多い")],
    req: ["photos"], check: "投稿日と曜日、空き枠の案内が予約台帳と合っているか。",
    build: g => `上のサロン基本情報をもとに、${g("period")}のInstagram投稿を5本計画してください。
- 使える写真：${g("photos")}
- その週の予定・話題：${g("topics")}
出力：
1. 投稿日・写真の番号・ねらい（新規向け／リピーター向け）を表にする
2. 各投稿の本文（150〜250字）とハッシュタグ
3. 平日昼の空き枠を案内する投稿を1本入れる` },
  { id: "T3", cat: "A", name: "リール動画の台本", desc: "15〜30秒のカット割り", tier: "default",
    fields: [F("material", "撮れる素材", "例：オフ前の爪、塗っている手元、完成した手元を回すカット", "area"), F("theme", "テーマ", "例：オフィスネイル3選")],
    req: ["theme"], check: "お客様の手を撮るときは、掲載の了解をもらっているか。",
    build: g => `上のサロン基本情報をもとに、15〜30秒のリール動画の台本を作ってください。
- 撮れる素材：${g("material")}
- テーマ：${g("theme")}
出力：
- 秒数ごとのカット割り（何を映すか）
- 画面に出す文字（1カット15字以内）
- 投稿文とハッシュタグ
- 最初の2秒で見続けてもらうための工夫を1つ` },
  { id: "T4", cat: "A", name: "キャンペーン告知", desc: "3案を出す。特典は人が入れる",
    fields: [F("title", "何の告知か", "例：12月のクリスマスデザイン"), F("menu", "対象メニュー", "例：クリスマス定額アート"), F("period", "期間", "例：12/1〜12/25"), F("place", "掲載先", "", "select", { options: ["Instagram", "LINE公式", "ホットペッパービューティーのブログ"] })],
    req: ["title"], check: "特典と割引はオーナーが決めて入れる。AIが書いた「30%OFF」をそのまま使いかけた失敗例があります。",
    build: g => `上のサロン基本情報をもとに、${g("title")}の告知文を3案作ってください。
- 対象メニュー：${g("menu")}
- 特典：本文では「＜特典＞」と空欄のままにしてください
- 期間：${g("period")}
- 掲載先：${g("place")}
条件：
- 案ごとにトーンを変える（落ち着いた／かわいい／短く要点だけ）
- 割引率や特典の中身は、こちらが入れるまで作らない` },
  { id: "T5", cat: "A", name: "Googleビジネスプロフィール", desc: "近所の新規客に届く紹介文", tier: "default",
    fields: [F("station", "最寄り駅", "例：三宮")],
    req: [], check: "営業時間・料金・住所がホットペッパービューティーや自社サイトとずれていないか。",
    build: (g, c) => `上のサロン基本情報をもとに、Googleビジネスプロフィールの文章を作ってください。
1. お店の紹介文（750字以内）：最寄り駅、得意なデザイン、どんな人に向いているかを入れる
2. 最新情報の投稿を3本（各200字程度）：新作デザイン、空き状況のお知らせ、よくある質問への答え
条件：
- 「${c.v.station ? c.v.station.trim() : "最寄り駅"} ネイルサロン」と探す人に伝わる言葉を使う
- 確認できないこと（受賞歴、「地域No.1」など）は書かない` },

  { id: "T6", cat: "B", name: "DM・LINEの返信", desc: "空き枠を貼って返信案", fromSlots: true,
    fields: [F("msg", "届いたメッセージ", "お名前は「お客様」に置き換えて貼ってください", "area"), F("slots", "空いている枠", "例：11/20(木) 10:00、14:30 ／ 11/22(土) 16:00"), F("time", "希望メニューの所要時間", "例：オフ込みで約2時間")],
    req: ["msg", "slots"], check: "日付と曜日、空き枠が予約台帳と合っているか。予約の確定はオーナーが行う。",
    build: g => `上のサロン基本情報をもとに、お客様からの問い合わせへの返信文を作ってください。
- 届いたメッセージ：${g("msg")}
- 空いている枠：${g("slots")}
- 希望メニューの所要時間：${g("time")}
条件：
- 空き枠は上に書いた枠だけを案内する
- まだ予約が確定していないことがわかる書き方にし、「ご希望の枠をお知らせください」で締める
- 150字以内で、LINEで読みやすいように改行する` },
  { id: "T7", cat: "B", name: "来店前のご案内", desc: "持ち物・遅刻・場所をまとめる", fromBooking: true,
    fields: [F("when", "日時・メニュー", "例：11/22(土) 16:00 ワンカラー"), F("ask", "お願い", "例：他店のジェルをオフする場合は事前に連絡、爪は伸ばしたままで来店", "area"), F("late", "遅刻した場合", "例：15分以上の遅刻はメニュー変更の場合あり"), F("cancel", "キャンセル規定", "例：前日50%、当日100%"), F("place", "場所の案内", "例：〇〇ビル3階。1階のインターホンで部屋番号を押す")],
    req: ["when"], check: "遅刻やキャンセルの扱いが、店の規定どおりか。",
    build: g => `上のサロン基本情報をもとに、予約が確定したお客様へ送る来店前のご案内を作ってください。
入れたいこと：
- 日時・メニュー：${g("when")}
- お願い：${g("ask")}
- 遅刻した場合：${g("late")}
- キャンセル規定：${g("cancel")}
- 場所の案内：${g("place")}
条件：箇条書きで、スマホの1画面に収まる長さにする` },
  { id: "T8", cat: "B", name: "キャンセル規定", desc: "規定文と、無断キャンセル時の連絡",
    fields: [F("rule", "店の規定", "例：前日50%、当日100%。無断キャンセルは次回以降の予約をお断りする場合あり", "area")],
    req: ["rule"], check: "キャンセル料の割合は店で決めたものか。実際の損害を大きく超える設定は消費者契約法で無効になることがあるため、不安なら専門家に相談する。",
    build: g => `上のサロン基本情報をもとに、次の2つを作ってください。
1. 予約ページに載せるキャンセル規定
   店の規定：${g("rule")}
2. 無断キャンセルがあったお客様への連絡文
   責める言い方は避け、体調を気づかいつつ、次回の予約方法とキャンセル規定を伝える
条件：規定の数字は、こちらが書いたものだけを使う` },

  { id: "T9", cat: "C", name: "デザイン案づくり", desc: "希望の言葉から3案と質問", tier: "default",
    fields: [F("words", "お客様の言葉", "例：「オフィスでも浮かないけど、少しだけ遊びたい」「くすみ系が好き」「爪は短め」", "area"), F("tech", "使える材料・技法", "例：マグネット、ミラーパウダー、手書きアート、パーツは小さめのみ"), F("budget", "予算", "例：7,000円前後")],
    req: ["words"], check: "お客様に見せるのはサンプルチップや過去の施術写真にする。AIで作った画像を「仕上がり」として見せない。",
    build: g => `上のサロン基本情報をもとに、お客様の希望をデザイン案にまとめてください。
- お客様の言葉：${g("words")}
- 使える材料・技法：${g("tech")}
- 予算：${g("budget")}
出力：
- デザイン案3つ（名前・色・配置・所要時間の目安）
- 案ごとに、お客様に確認する質問を1つずつ
- 予算に収まるかの目安（料金は上のメニュー表から計算する）` },
  { id: "T10", cat: "C", name: "アフターケアの案内", desc: "効果は言い切らない",
    fields: [F("menu", "施術内容", "例：ジェルネイル（ワンカラー）"), F("points", "伝えたいこと", "例：ネイルオイルの使い方、自分で剥がさない、浮いたら連絡、付け替えの目安は3〜4週間", "area")],
    req: ["menu"], check: "健康に関わる案内が、厚生労働省の衛生管理指針や使っているジェルのメーカー資料と合っているか。",
    build: g => `上のサロン基本情報をもとに、施術後のお客様に渡すアフターケアの案内を作ってください。
- 施術内容：${g("menu")}
- 伝えたいこと：${g("points")}
条件：
- 「爪が強くなる」「爪が伸びる」など、効果を言い切る表現は使わない
- 赤み・かゆみなどが出たら、施術をやめて皮膚科を受診するよう案内する
- A5サイズ1枚に収まる長さにする` },

  { id: "T11", cat: "D", name: "口コミへの返信", desc: "具体的に。言い訳はしない",
    fields: [F("review", "口コミ本文", "ここに口コミを貼る", "area"), F("fact", "実際にあったこと", "例：初来店。施術が予定より20分延びた")],
    req: ["review"], check: "公開の場に出る文章なので、事実と違う点や、お客様が特定される内容がないか。",
    build: g => `上のサロン基本情報をもとに、次の口コミへの返信文を作ってください。
- 口コミ本文：${g("review")}
- 実際にあったこと：${g("fact")}
条件：
- 口コミの内容に具体的に触れる（定型文にしない）
- 厳しい内容なら、言い訳をせず、おわびと今後の対応を書く
- 事実と違うと思われる点は、返信文とは別に書き出す
- 200字以内。お客様が特定されることは書かない` },
  { id: "T12", cat: "D", name: "来店のお礼", desc: "次回の目安を添える", fromKarte: true,
    fields: [F("menu", "施術内容", "例：くすみピンク＋ストーン"), F("topic", "施術中に出た話題", "例：来月、結婚式に参列する"), F("next", "付け替えの目安", "例：3〜4週間後")],
    req: ["menu"], check: "話題はお客様ご本人が話した範囲だけにする。",
    build: g => `上のサロン基本情報をもとに、来店の翌日に送るお礼メッセージを作ってください。
- 施術内容：${g("menu")}
- 施術中に出た話題：${g("topic")}
- 付け替えの目安：${g("next")}
条件：
- 話題には1行だけ触れる
- 次回の目安の時期と、予約方法を書く
- 押し付けない言い方で、100字以内` },
  { id: "T13", cat: "D", name: "久しぶりのお客様へ", desc: "売り込まない1通目", fromKarte: true,
    fields: [F("last", "最後の来店", "例：約3か月前"), F("prev", "前回の施術", "例：ニュアンスアート（ブルー系）"), F("news", "お知らせしたいこと", "例：冬の新作デザインを始めた、平日昼の空きが増えた")],
    req: ["last"], check: "LINE公式やメールの配信に同意しているお客様だけに送る。",
    build: g => `上のサロン基本情報をもとに、しばらく来店のないお客様へ送るメッセージを作ってください。
- 最後の来店：${g("last")}
- 前回の施術：${g("prev")}
- お知らせしたいこと：${g("news")}
条件：
- 1通目は売り込まず、お礼と近況のお知らせにする
- 割引は付けない（付ける場合はこちらで書き足す）
- 配信を止めたい場合の連絡方法を一言入れる
- 100字以内` },

  { id: "T14", cat: "E", name: "求人原稿", desc: "求人サイト用とInstagram用", tier: "default",
    fields: [F("pay", "雇用形態・給与", "例：業務委託、歩合〇% ／ パート、時給〇円"), F("hours", "勤務日数・時間", "例：週3日〜、10:00〜17:00"), F("want", "求める人", "例：ジェル検定中級以上、ブランク可"), F("good", "お店の良いところ", "例：練習用の材料は店負担、子育て中のスタッフがいる", "area")],
    req: ["pay"], check: "給与と条件が実際の契約と同じか。性別や年齢を限る書き方は原則できないので、入っていないか。",
    build: g => `上のサロン基本情報をもとに、ネイリストの求人原稿を作ってください。
- 雇用形態・給与：${g("pay")}
- 勤務日数・時間：${g("hours")}
- 求める人：${g("want")}
- お店の良いところ：${g("good")}
条件：
- 給与・条件はこちらが書いた内容だけを使う
- 施術以外の業務も含めて、仕事内容を具体的に書く
- 求人サイト用（800字程度）とInstagram用（200字程度）の2種類` },
  { id: "T15", cat: "E", name: "新人向けの接客Q&A集", desc: "ベテランの答え方を共有する", tier: "default",
    fields: [F("qa", "よくある質問と、ベテランの答え方", "例：\nQ. ジェルは爪に悪いですか？ → 〇〇さんの答え方：…\nQ. どのくらい持ちますか？ → …", "area")],
    req: ["qa"], check: "健康や医療に関わる答えを、AIが勝手に足していないか。",
    build: g => `上のサロン基本情報をもとに、新人スタッフ向けの接客Q&A集を作ってください。
- よくある質問と、ベテランの答え方：
${g("qa")}
条件：
- 答えは上に書いたベテランの答え方を元にし、足りないところは「要確認」と書く
- 1問ごとに「言わないほうがいいこと」を1行添える
- 印刷してスタッフルームに貼れる形にする` },

  { id: "T16", cat: "F", name: "メニュー説明・値上げ告知", desc: "理由と時期を、感謝とともに",
    fields: [F("mode", "作るもの", "", "select", { options: ["メニュー説明", "値上げのお知らせ"] }),
      F("aname", "メニュー名と料金", "例：大人のニュアンスコース 8,800円", "text", { show: v => v.mode !== "値上げのお知らせ" }),
      F("acontent", "中身", "例：ケア込み、オフ別、所要時間90分、アートは10本中2本まで", "text", { show: v => v.mode !== "値上げのお知らせ" }),
      F("afor", "向いている人", "例：オフィスでも浮かないデザインにしたい人", "text", { show: v => v.mode !== "値上げのお知らせ" }),
      F("bmenu", "対象メニューと新旧の料金", "例：ワンカラー 5,500円 → 6,050円", "text", { show: v => v.mode === "値上げのお知らせ" }),
      F("bwhen", "時期", "例：2027年1月のご予約から", "text", { show: v => v.mode === "値上げのお知らせ" }),
      F("bwhy", "理由", "例：材料費と光熱費の上昇", "text", { show: v => v.mode === "値上げのお知らせ" }),
      F("bkeep", "据え置くメニュー", "例：オフ、ケアのみ", "text", { show: v => v.mode === "値上げのお知らせ" })],
    req: [], check: "料金と時期に間違いがないか。「通常〇円が今だけ〇円」のような表示は、根拠がないと景品表示法の問題になる。",
    build: (g, c) => c.v.mode === "値上げのお知らせ" ? `上のサロン基本情報をもとに、値上げのお知らせを作ってください。
- 対象メニューと新旧の料金：${g("bmenu")}
- 時期：${g("bwhen")}
- 理由：${g("bwhy")}
- 据え置くメニュー：${g("bkeep")}
→ 店内掲示用とLINE用の2種類。言い訳がましくならず、感謝が伝わる文面にする` : `上のサロン基本情報をもとに、メニュー説明を作ってください。
- メニュー名と料金：${g("aname")}
- 中身：${g("acontent")}
- 向いている人：${g("afor")}
→ 予約サイトに載せる説明文（100字以内）と、メニュー名の案を3つ` },
  { id: "T17", cat: "F", name: "月次の振り返り", desc: "来月やることを3つに絞る", tier: "default",
    fields: [F("nums", "先月の数字", "例：売上〇円、来店〇人（新規〇人・再来〇人）、客単価〇円、平日昼の稼働率〇%", "area"), F("compare", "前の月と去年の同じ月", "例：前月 売上〇円、去年11月 売上〇円"), F("did", "先月やったこと", "例：リールを週2本、口コミに全件返信")],
    req: ["nums"], check: "AIの計算は、電卓や表計算ソフトで検算する。",
    build: g => `上のサロン基本情報をもとに、先月の振り返りを手伝ってください。
- 先月の数字：${g("nums")}
- 前の月と去年の同じ月：${g("compare")}
- 先月やったこと：${g("did")}
出力：
1. 数字から読めることを3つ（計算した数字は式も書く）
2. 来月やることを3つ（手間の小さい順）
3. 判断に足りない数字があれば、来月から何を記録すればよいか` },
  { id: "T18", cat: "F", name: "予約の重複チェック", desc: "名前はA様・B様にして貼る", noT0: true,
    fields: [F("list", "予約一覧", "例：\n11/20 10:00-12:00 A様 ワンカラー（ホットペッパー）\n11/20 11:30-13:00 B様 オフ＋ケア（LINE）", "area"), F("gap", "1件ごとに必要な片付け・準備の時間", "例：15分")],
    req: ["list"], check: "お客様の名前はA様・B様などに置き換えて貼る。AIの指摘は、元の予約台帳で必ず確かめる。",
    build: g => `次の予約一覧に、ダブルブッキングや片付け時間の不足がないか確認してください。
- 予約一覧：
${g("list")}
- 1件ごとに必要な片付け・準備の時間：${g("gap")}
出力：重なっている予約と、間隔が足りない予約だけを一覧にする` },

  { id: "T19", cat: "G", name: "外国人のお客様への対応", desc: "英・中・韓に。訳し戻し付き", tier: "default",
    fields: [F("kind", "作るもの", "例：予約DMへの返信／メニュー表／来店前のご案内"), F("src", "元の日本語", "ここに貼る", "area"), F("lang", "言語", "例：英語・中国語（簡体字）・韓国語")],
    req: ["src"], check: "料金・日時・規定が元の日本語と同じか。問診の翻訳は一度確かめたものを店で固定し、毎回AIに訳させない。",
    build: g => `上のサロン基本情報をもとに、外国人のお客様向けの文章を作ってください。
- 作るもの：${g("kind")}
- 元の日本語：${g("src")}
- 言語：${g("lang")}
条件：
- やさしい表現にし、料金・時間・キャンセル規定は元の日本語どおりにする
- 各言語の下に、日本語への訳し戻しを付ける
- アレルギーや持病を聞く質問は、指差しで答えられる「はい／いいえ」の形にする` },
  { id: "T20", cat: "G", name: "経費の下ごしらえ", desc: "レシートから経費の一覧", noT0: true, image: "レシートの写真（任意）",
    fields: [F("receipt", "レシートの内容", "写真を付けるか、内容をここに貼る", "area"), F("cats", "分けたい項目", "例：材料費、消耗品費、広告費、水道光熱費、通信費")],
    req: [], check: "金額の読み取り違いがないか、元のレシートと照らし合わせる。経費にできるかの最終判断は、税理士や税務署に確認する。",
    build: (g, c) => `次のレシートの内容から、経費の一覧表を作ってください。
- レシート：${c.img ? "添付の写真" + (c.v.receipt && c.v.receipt.trim() ? "と、次の内容\n" + c.v.receipt.trim() : "") : g("receipt")}
- 分けたい項目：${g("cats")}
出力：
- 日付・支払先・金額・項目の表と、金額の合計
- どの項目にするか迷うものは「要確認」と書く` },
  { id: "T21", cat: "G", name: "チラシ・POP・メニュー表", desc: "見出し3案と配置案", tier: "default",
    fields: [F("kind", "作るもの", "", "select", { options: ["チラシ", "店頭POP", "メニュー表"] }), F("goal", "目的", "例：近所の新規客を増やす、ケア付きメニューを知ってもらう"), F("menu", "載せるメニューと料金", "例：ワンカラー 5,500円、ケア付き 7,700円", "area"), F("size", "大きさ", "例：A5片面、A4のPOP")],
    req: ["goal"], check: "施術例の写真は実物を使う。料金と営業時間が予約サイトと同じか。",
    build: g => `上のサロン基本情報をもとに、${g("kind")}の文面を作ってください。
- 目的：${g("goal")}
- 載せるメニューと料金：${g("menu")}
- 大きさ：${g("size")}
出力：
- 見出し案を3つ
- 大きさに収まる量の本文
- どこに何を置くかの配置案
条件：料金はこちらが書いた金額だけを使い、効果を言い切る表現は使わない` },
  { id: "T22", cat: "G", name: "近所の価格調査", desc: "料金の比較表と出典", tier: "default",
    note: "このページのClaudeはネットを検索できません。各店の料金は公式ページなどで調べて貼ってください。表にまとめて、自店と比べます。",
    fields: [F("area", "駅名・地域", "例：三宮駅から徒歩10分以内"), F("menus", "比べたいメニュー", "例：ワンカラー、定額アート、オフ、ケア"), F("data", "調べた料金（店名・メニュー・料金・確認した日・URL）", "例：\nA店 ワンカラー 6,000円 11/19確認 https://…\nB店 ワンカラー 5,000円 11/19確認 https://…", "area"), F("mine", "自店の料金", "例：ワンカラー 5,500円")],
    req: ["data"], check: "料金は出典のページで確かめ、他店の文章や写真は使わない。料金を決めるのはオーナー。",
    build: g => `次は${g("area")}周辺のネイルサロンについて、自分で調べた料金です。表にまとめてください。
- 比べたいメニュー：${g("menus")}
- 調べた料金：
${g("data")}
出力：
- 店名・メニュー・料金・確認した日付・出典URLの表（上に貼った内容だけを使い、足さない）
- 自店の料金（${g("mine")}）と比べた、高い・同じくらい・安いの位置づけ` }
];

const TP = { sel: "T1", vals: {}, img: null, t0: {}, t0Ref: null, t0Last: "", ctl: null };
function tv(id) {
  if (!TP.vals[id]) {
    const t = TPLS.find(x => x.id === id), v = {};
    for (const f of t.fields) v[f.k] = f.def ? f.def() : f.type === "select" ? f.options[0] : "";
    TP.vals[id] = v;
  }
  return TP.vals[id];
}
function t0Text() {
  return ["# サロン基本情報", ...T0_FIELDS.map(([k, label]) => `- ${label}：${(TP.t0[k] || "").trim() || "（未記入）"}`)].join("\n");
}
function tplPrompt(t, hasImg) {
  const v = tv(t.id);
  const g = k => (v[k] || "").trim() || "（指定なし）";
  const body = t.build(g, { v, img: !!hasImg });
  return t.noT0 ? body : t0Text() + "\n\n" + body;
}
function t0Count() { return T0_FIELDS.filter(([k]) => (TP.t0[k] || "").trim()).length; }

function renderT0() {
  const box = $("#t0-fields");
  box.textContent = "";
  for (const [k, label, ph] of T0_FIELDS) {
    const id = "t0-" + k;
    const inp = h("input", { type: "text", id, maxlength: "120", placeholder: ph, value: TP.t0[k] || "", disabled: S.role !== "admin" });
    inp.addEventListener("input", () => { TP.t0[k] = inp.value; updateT0Count(); saveT0(); updatePromptView(); });
    box.append(h("div", { class: "field" }, h("label", { for: id, text: label }), inp));
  }
  if (S.role !== "admin") box.append(h("p", { class: "hint", text: "お店の基本情報は、オーナーだけが変更できます。" }));
  else if (!t0Count()) {
    const b = h("button", { class: "btn ghost sm", type: "button", style: "justify-self:start" }, "例を入れてみる");
    b.addEventListener("click", () => { TP.t0 = Object.assign({}, SAMPLE_T0); renderT0(); saveT0(); updatePromptView(); renderHome(); });
    box.append(b);
  }
  updateT0Count();
}
function updateT0Count() {
  const n = t0Count(), el = $("#t0-count");
  el.textContent = `${n}/10 項目`;
  el.className = "pill " + (n >= 7 ? "later" : n ? "soon" : "few");
}
let t0Timer = null, t0Q = Promise.resolve();
function saveT0() {
  clearTimeout(t0Timer);
  const st = $("#t0-status");
  t0Timer = setTimeout(() => {
    if (S.mode !== "db" || !TP.t0Ref) { st.textContent = ""; return; }
    const body = {};
    for (const [k] of T0_FIELDS) body[k] = String(TP.t0[k] || "").slice(0, 120);
    const json = JSON.stringify(body);
    if (json === TP.t0Last) return;
    TP.t0Last = json;
    st.textContent = "保存しています…";
    t0Q = t0Q.then(() => TP.t0Ref.set(body)).then(() => { st.textContent = "保存しました。"; }).catch(e => { st.textContent = dbErr(e); TP.t0Last = ""; });
  }, 900);
}

function renderTplList() {
  const list = $("#tpl-list");
  list.textContent = "";
  for (const c of CATS) {
    const items = TPLS.filter(t => t.cat === c.id);
    list.append(h("p", { class: "tcat", text: `業務${c.id}｜${c.name}` }));
    for (const t of items) {
      list.append(h("button", { class: "tbtn", type: "button", "aria-current": t.id === TP.sel ? "true" : null, onclick: () => selectTpl(t.id) },
        h("span", { class: "tno2", text: t.id }), h("span", { class: "tnm", text: t.name }), h("span", { class: "tds", text: t.desc })));
    }
  }
}
function selectTpl(id) {
  if (TP.ctl) TP.ctl.abort();
  TP.sel = id; TP.img = null;
  renderTplList(); renderTplMain();
  if (window.matchMedia("(max-width: 860px)").matches) { const m = $("#tpl-main"); if (m) m.scrollIntoView({ block: "start" }); }
}
function updatePromptView() {
  const t = TPLS.find(x => x.id === TP.sel), pre = $("#tpl-prompt");
  if (t && pre) pre.textContent = tplPrompt(t, !!TP.img);
}
function slotsText() {
  return P.days.filter(d => d.state === "open" && parseSlots(d.slots).length).map(d => `${mdw(d.date)} ${parseSlots(d.slots).join("、")}`).join(" ／ ");
}
function fillFromKarte(t, cid) {
  const c = S.customers.find(x => x.id === cid);
  if (!c) return;
  const vs = [...(c.visits || [])].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const lv = vs[vs.length - 1], cy = cycle(vs, todayStr()), v = tv(t.id);
  if (t.id === "T12") {
    v.menu = lv ? lv.menu || "" : "";
    v.topic = lv && lv.summary ? (lv.summary.topics || []).join("、") : "";
    v.next = cy.avg ? `約${cy.avg}日後（${mdw(cy.next)}ごろ）` : "";
  } else {
    v.last = cy.last ? `約${diffDays(cy.last, todayStr())}日前（${ymdw(cy.last)}）` : "";
    v.prev = lv ? lv.menu || "" : "";
  }
  renderTplMain();
}

function renderTplMain() {
  const t = TPLS.find(x => x.id === TP.sel), m = $("#tpl-main"), v = tv(t.id);
  const cat = CATS.find(c => c.id === t.cat);
  m.textContent = "";
  m.append(h("p", { class: "tcat", style: "margin:0", text: `業務${cat.id}｜${cat.name}` }),
    h("h3", { class: "h", style: "margin:4px 0 2px", text: `${t.id} ${t.name}` }),
    h("p", { class: "hint", style: "margin:0 0 12px", text: t.desc }));
  if (t.note) m.append(h("p", { class: "note", style: "margin:0 0 12px", text: t.note }));
  if (!t.noT0 && t0Count() === 0) m.append(h("p", { class: "note", style: "margin:0 0 12px", text: "T0（お店の基本情報）がまだ空です。左で書いておくと、お店らしい文章になります。" }));

  const form = h("div", { class: "stack" });
  if (t.fromKarte && S.customers.length) {
    const sel = h("select", { id: "tpl-cust" }, h("option", { value: "" }, "選ぶと、下の欄に入ります"), ...sorted().map(o => h("option", { value: o.c.id }, o.c.name || "（名前なし）")));
    sel.addEventListener("change", () => { if (sel.value) fillFromKarte(t, sel.value); });
    form.append(h("div", { class: "field" }, h("label", { for: "tpl-cust", text: "カルテのお客様から入れる" }), sel,
      h("span", { class: "hint", style: "margin:2px 0 0", text: "お名前はAIに送りません。施術内容・話題・周期だけを入れます。" })));
  }
  if (t.fromSlots) {
    const bb = h("button", { class: "btn sm", type: "button" }, "予約台帳から空き枠を入れる（今日から7日分）");
    bb.addEventListener("click", () => { const s = ledgerSlotsText(7); if (s) { v.slots = s; renderTplMain(); } else bb.textContent = BK.loaded ? "7日以内に空き枠がありません" : "予約台帳を読み込み中です"; });
    const b = h("button", { class: "btn ghost sm", type: "button" }, "投稿画像の予約表から空き枠を入れる");
    b.addEventListener("click", () => { const s = slotsText(); if (s) { v.slots = s; renderTplMain(); } else b.textContent = "予約表に空き時間がありません"; });
    form.append(h("div", { class: "row", style: "margin-top:0" }, bb, b));
  }
  if (t.fromBooking) {
    const t0 = todayStr(), up = BK.list.filter(b => b.date >= t0).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).slice(0, 40);
    if (up.length) {
      const sel = h("select", { id: "tpl-bk" }, h("option", { value: "" }, "選ぶと、日時・メニューが入ります"), ...up.map(b => h("option", { value: b.id }, `${mdw(b.date)} ${b.start} ${b.name}${b.menu ? " " + b.menu : ""}`)));
      sel.addEventListener("change", () => {
        const b = BK.list.find(x => x.id === sel.value);
        if (!b) return;
        v.when = `${mdw(b.date)} ${b.start}${b.menu ? " " + b.menu : ""}`;
        renderTplMain();
      });
      form.append(h("div", { class: "field" }, h("label", { for: "tpl-bk", text: "予約台帳から入れる" }), sel,
        h("span", { class: "hint", style: "margin:2px 0 0", text: "お名前はAIに送りません。日時とメニューだけを入れます。" })));
    }
  }
  for (const f of t.fields) {
    if (f.show && !f.show(v)) continue;
    const id = `tf-${t.id}-${f.k}`;
    let el;
    if (f.type === "select") {
      el = h("select", { id }, ...f.options.map(o => h("option", { value: o }, o)));
      el.value = v[f.k];
      el.addEventListener("change", () => { v[f.k] = el.value; if (t.fields.some(x => x.show)) renderTplMain(); else updatePromptView(); });
    } else if (f.type === "area") {
      el = h("textarea", { id, rows: "4", placeholder: f.ph });
      el.value = v[f.k];
      el.addEventListener("input", () => { v[f.k] = el.value; updatePromptView(); });
    } else {
      el = h("input", { type: "text", id, placeholder: f.ph, value: v[f.k] });
      el.addEventListener("input", () => { v[f.k] = el.value; updatePromptView(); });
    }
    form.append(h("div", { class: "field" }, h("label", { for: id, text: f.label }), el));
  }
  if (t.image) {
    const fi = h("input", { type: "file", id: "tpl-img", accept: "image/jpeg,image/png,image/webp" });
    const st = h("span", { class: "hint", style: "margin:2px 0 0", text: TP.img ? `選択中：${TP.img.name}` : "写真はClaudeに見せるだけで、保存はしません。" });
    fi.addEventListener("change", () => { TP.img = fi.files && fi.files[0] ? fi.files[0] : null; st.textContent = TP.img ? `選択中：${TP.img.name}` : "写真はClaudeに見せるだけで、保存はしません。"; updatePromptView(); });
    form.append(h("div", { class: "field" }, h("label", { for: "tpl-img", text: t.image }), fi, st));
  }
  m.append(form);

  const run = h("button", { class: "btn primary", type: "button", id: "tpl-run", disabled: !aiCan() }, "Claudeで下書き");
  const stop = h("button", { class: "btn ghost", type: "button", id: "tpl-stop", hidden: true }, "止める");
  const copyP = h("button", { class: "btn ghost", type: "button" }, "依頼文をコピー");
  run.addEventListener("click", () => runTpl(t));
  stop.addEventListener("click", () => TP.ctl && TP.ctl.abort());
  copyP.addEventListener("click", async () => { const ok = await copyText(tplPrompt(t, !!TP.img), null); copyP.textContent = ok ? "コピーしました" : "コピーできませんでした"; setTimeout(() => { copyP.textContent = "依頼文をコピー"; }, 2000); });
  m.append(h("p", { class: "err", id: "tpl-err", role: "alert" }),
    h("div", { class: "row" }, run, stop, copyP, h("span", { class: "hint", id: "tpl-note", role: "status", style: "margin:0", text: aiCan() || S.loading ? "" : "Claudeが使えないときは「依頼文をコピー」で、ほかのAIに貼って使えます。" })));
  const out = h("textarea", { id: "tpl-out", rows: "12", style: "margin-top:12px", placeholder: "ここに下書きが入ります。直してから使ってください。" });
  out.value = v.__out || "";
  out.addEventListener("input", () => { v.__out = out.value; });
  const copyOut = h("button", { class: "btn ghost sm", type: "button" }, "下書きをコピー");
  copyOut.addEventListener("click", () => copyText(out.value, $("#tpl-note")));
  m.append(h("label", { for: "tpl-out", class: "sr-only", text: "下書き" }), out, h("div", { class: "row" }, copyOut));
  m.append(h("div", { class: "checkbox" }, h("b", { text: "確認すること" }), h("span", { text: t.check })));
  m.append(h("details", { style: "margin-top:12px" }, h("summary", null, "Claudeに送る依頼文を見る"), h("pre", { class: "prompt", id: "tpl-prompt", text: tplPrompt(t, !!TP.img) })));
}

async function runTpl(t) {
  const v = tv(t.id), err = $("#tpl-err"), note = $("#tpl-note"), out = $("#tpl-out"), run = $("#tpl-run"), stop = $("#tpl-stop");
  err.textContent = "";
  if (!aiReal()) { err.textContent = NO_AI + "「依頼文をコピー」で、ほかのAIに貼って使えます。"; return; }
  const miss = (t.req || []).map(k => t.fields.find(f => f.k === k)).filter(f => f && !(f.show && !f.show(v)) && !(v[f.k] || "").trim());
  if (miss.length) { err.textContent = `「${miss.map(f => f.label).join("」「")}」を入れてください。`; return; }
  if (t.id === "T20" && !TP.img && !(v.receipt || "").trim()) { err.textContent = "レシートの写真を付けるか、内容を貼ってください。"; return; }
  let images;
  if (TP.img) {
    try {
      const lim = await S.sample.limits();
      if (lim && lim.images && lim.images.mediaTypes.includes(TP.img.type) && TP.img.size <= lim.images.maxInputBytes) images = [TP.img];
    } catch (e) {}
    if (!images) { err.textContent = "この写真はClaudeに見せられません。JPEGかPNGの写真にするか、内容を文字で入れてください。"; return; }
  }
  const before = out.value;
  TP.ctl = new AbortController();
  run.disabled = true; stop.hidden = false;
  note.textContent = t.tier === "default" ? "Claudeが考えています…（長めの文章は30秒ほどかかります）" : "Claudeが考えています…";
  try {
    const opts = { modelTier: t.tier || "quick", cache: false, signal: TP.ctl.signal, onText: ({ text }) => { out.value = text; v.__out = text; note.textContent = "書いています…"; } };
    if (images) opts.images = images;
    const { truncated } = await S.sample(tplPrompt(t, !!images), opts);
    note.textContent = truncated ? "途中で切れました。入力を短くして、もう一度押してください。" : "下書きができました。「確認すること」を見てから使ってください。";
  } catch (e) {
    if (e && e.code === "refused") { out.value = before; v.__out = before; } else if (e && e.text) { out.value = e.text; v.__out = e.text; }
    note.textContent = aiErr(e);
    disableAiIf(e);
  } finally {
    TP.ctl = null;
    const r = $("#tpl-run"), s = $("#tpl-stop");
    if (r) r.disabled = !aiCan();
    if (s) s.hidden = true;
  }
}
function initTpl() {
  renderT0();
  renderTplList();
  renderTplMain();
}

/* ---------- 画面の切り替え ---------- */
function route() {
  const hs = location.hash.slice(1);
  const v = ["book", "post", "karte", "tpl"].includes(hs) || (hs === "staff" && S.role === "admin") ? hs : "home";
  for (const k of ["home", "book", "post", "karte", "tpl", "staff"]) {
    $("#view-" + k).hidden = v !== k;
    $("#tab-" + k).setAttribute("aria-current", v === k ? "page" : "false");
  }
}

/* ---------- 起動 ---------- */
function initKarte() {
  resetForm();
  $("#add-cust").addEventListener("click", () => addCustomer($("#new-name").value));
  $("#new-name").addEventListener("keydown", e => { if (e.key === "Enter") addCustomer($("#new-name").value); });
  document.querySelectorAll(".add-samples").forEach(b => b.addEventListener("click", addSamples));
  $("#search").addEventListener("input", renderList);
  $("#back").addEventListener("click", () => select(null));
  $("#v-ai").addEventListener("click", () => saveVisit(true));
  $("#v-plain").addEventListener("click", () => saveVisit(false));
  renderKarte();
}

/* ========== サンプル（オーナーが「サンプルを入れる」で使う） ========== */
const SAMPLE_T0 = {
  name: "nail salon Lune", place: "三宮駅から徒歩5分", hours: "10:00〜19:00、火曜定休", style: "店舗、ネイリスト3名",
  strength: "ニュアンス、マグネット、手書きアート", customers: "20〜40代の会社員。オフィスでも浮かないデザインの希望が多い",
  menu: "ワンカラー 5,500円、定額アート 7,700円、オフ 1,100円", booking: "LINE公式、InstagramのDM",
  tone: "丁寧で親しみやすく、絵文字は1投稿2個まで", ng: "「爪が強くなる」など効果の断定、「地域No.1」など根拠のない言い切り"
};
const SAMPLE_PROF = {
  "みさき様": { trend: "長さは短め、パーツなしが前提。秋からはボルドーやラメなど、深い色を楽しんでいる。", topics: ["園のクリスマス会", "年末の忘年会", "運動会のあとの近況"], proposal: "クリスマスに合わせて、短めでも映える赤系のグラデーションを提案する。", greeting: "みさき様、いつもありがとうございます。運動会のあと、少し落ち着かれましたか？クリスマス会に向けて、短めでも映える赤系のデザインをご用意しています。ご都合のよい日があれば教えてください。" },
  "あやの様": { trend: "インターン中は控えめが基本。クリアやワンポイントなど、さりげないデザインを選んでいる。", topics: ["来月のライブ", "インターンの様子", "就活の進み具合"], proposal: "ライブに合わせて、推しの色をワンポイントで入れるデザインを提案する。", greeting: "あやの様、いつもありがとうございます。インターンはいかがですか？来月のライブに合わせて、推しの色をさりげなく入れるデザインもできます。ご希望の日があればお知らせください。" },
  "R様": { trend: "フットのみ。季節ごとに色を変えていて、冬はボルドーなど深い色が好み。", topics: ["朝のクラスの様子", "冬のスタジオ", "年末年始の予定"], proposal: "年末年始に合わせて、ラメを足した華やかなフットを提案する。かかとのケアも一緒に案内する。", greeting: "R様、いつもありがとうございます。朝のクラスには慣れてきましたか？年末年始に向けて、少し華やかなフットのデザインをご用意しています。ご都合のよい日を教えてください。" },
  "ちひろ様": { trend: "シンプル派。ベージュ〜グレージュに、細いラインを足すデザインが定番になってきた。", topics: ["年末の北海道への帰省", "近所のパン屋さん", "在宅ワークの様子"], proposal: "帰省の前に、冬らしい色に細ラインを合わせたデザインを提案する。乾燥しやすい時期のお手入れも案内する。", greeting: "ちひろ様、いつもありがとうございます。帰省のご準備は進んでいますか？お出かけ前に、冬らしい色のデザインをご用意できます。ご希望の日があれば教えてください。" },
  "T・M様": { trend: "初来店。ピンクにストーンを合わせた、かわいらしいデザインが好み。", topics: ["来月の誕生日", "前回のネイルの持ち具合"], proposal: "誕生日に合わせて、お祝いらしいデザインを提案する。来店時に、前回の持ちを確認する。", greeting: "T・M様、先日はご来店ありがとうございました。その後、ネイルの持ちはいかがですか？お誕生日に向けたデザインもご相談いただけます。気になることがあれば、いつでもご連絡ください。" },
  "S様": { trend: "結婚式に向けて、白やミルキーピンクなど清楚な色。パールは少なめが好み。", topics: ["来週の前撮り", "ドレスとブーケ（白とグリーン）", "式の準備の進み具合"], proposal: "前撮りの前に、パール少なめ＋レースの本番デザインを決める。本番は式の1週間前に予約する。", greeting: "S様、いつもありがとうございます。前撮りが近づいてきましたね。試作をもとに、パール少なめの本番デザインを一緒に決められたらと思います。ご都合のよい日を教えてください。" }
};
function showIdeas(arr, msg) {
  const list = $("#t-idea-list");
  list.textContent = "";
  $("#t-note").textContent = msg;
  for (const o of arr) list.append(h("button", { class: "idea", type: "button", onclick: () => fillTopic(o) }, h("b", { text: o.head }), h("span", { text: o.body })));
}

/* ========== スタッフの記録（管理者用） ========== */
Object.assign(S, { role: "staff", staff: [], staffSel: null, staffBusy: false, staffCtl: null, staffStatus: "", staffFor: null, staffCol: null });
const KIND = { good: "良かった点", issue: "気になった点", memo: "メモ" };
const KIND_PILL = { good: "later", issue: "late", memo: "few" };
const PERIOD_KEY = "salon-karte-period";
const PERIODS = [{ k: "m1", label: "1か月", months: 1 }, { k: "m3", label: "3か月", months: 3 }, { k: "m6", label: "半年", months: 6 }, { k: "y1", label: "1年", months: 12 }, { k: "all", label: "全体", months: 0 }];
S.staffPeriod = "m3";
const periodOf = k => PERIODS.find(p => p.k === k) || PERIODS[1];
function periodStart(k) {
  const p = periodOf(k);
  if (!p.months) return null;
  const d = parse(todayStr()), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() - p.months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toStr(d);
}
function notesIn(m, k) {
  const start = periodStart(k), t = todayStr();
  return (m.notes || []).filter(n => parse(n.date) && (!start || n.date >= start) && n.date <= t);
}
function sigOf(notes) {
  const str = notes.map(n => n.id + ":" + (n.text || "").length).sort().join(",");
  let x = 5381;
  for (let i = 0; i < str.length; i++) x = ((x << 5) + x + str.charCodeAt(i)) >>> 0;
  return notes.length + "-" + x.toString(36);
}
const getSum = (m, k) => (m.summaries || {})[k] || (k === "all" ? m.summary : null) || null;
const fmtYMD = s => { const d = parse(s); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };

const HARUKA_Y = { n: 12, overview: "この1年は、前回の面談で決めた目標（指名を増やす・アートの幅を広げる）に沿った記録が続いています。予約の入力ミスは、読み上げ確認を始めてからなくなりました。",
  strengths: ["手書きアートの講習に参加し、学んだ内容を店内で共有した。夏の定額デザインは、1つが月でいちばん選ばれた", "予約の入力ミスのあと、読み上げ確認を始めてミスがなくなった", "指名のお客様が増え、リールづくりや新人への指導にも自分から取り組んでいる"],
  growth: ["アートの工程で時間を使い、施術が予定より15分延びた", "消毒チェック表に記入もれが1回あった", "忙しい日に、後輩への声かけが少なくなっていた"],
  talk: ["前回の面談で決めた目標を振り返る", "次の1年の目標を一緒に決める", "アートの時間配分を見直す"] };
const MIO_ALL = { n: 9, overview: "入社から約4か月で、ケア、ワンカラーと、担当できる施術が順に増えています。準備や練習に自分から動く記録が続いています。オフの時間と電話での説明が、次の課題です。",
  strengths: ["道具の準備と片付けを、言われる前に進めてくれる", "ケアのチェックに合格し、ワンカラーを1人で担当できるようになった", "明るい声かけが、口コミで名前を挙げて褒められた"],
  growth: ["オフに時間がかかり、次のお客様を5分お待たせした", "予約の電話で、キャンセル規定の説明が抜けた", "ケアの仕上がりにムラがあった（その後、チェックに合格）"],
  talk: ["入社からの振り返りをして、次に覚える施術を決める", "オフの手順を一緒に確認する", "電話で説明する項目のメモを用意する"] };
const DEMO_STAFF_SUM = {
  "はるか": {
    m1: { n: 4, overview: "この1か月は、発信と指名で良い結果が出ています。施術時間と消毒の記録が課題です。",
      strengths: ["リールの台本を自分から作り、保存数が普段より多かった", "指名のお客様が今月2人増えた"],
      growth: ["アートの工程で時間を使い、施術が予定より15分延びた", "消毒チェック表に記入もれが1回あった"],
      talk: ["アートの時間配分を一緒に見直す", "消毒チェック表を書くタイミングを確認する"] },
    m3: { n: 6, overview: "この3か月は、お客様対応・発信・後輩への指導で、良い記録が続いています。時間配分と記録の徹底が、次の課題です。",
      strengths: ["カウンセリングが丁寧で、希望を3つに整理して確認していた", "新人に、オフの手順を自分から教えていた", "リールの台本を自分から作り、指名も今月2人増えた"],
      growth: ["アートの工程で時間を使い、施術が予定より15分延びた", "消毒チェック表に記入もれが1回あった"],
      talk: ["アートの時間配分を一緒に見直す", "リール作りを担当として任せるか相談する", "消毒チェック表を書くタイミングを確認する"] },
    m6: { n: 8, overview: "この半年は、デザインの提案・発信・指名で成果が出ています。後輩への関わりは、声かけが少なかった時期のあと、自分から教える記録があります。",
      strengths: ["夏の定額デザインを3つ考え、1つが月でいちばん選ばれた", "新人に、オフの手順を自分から教えていた", "リールの台本を自分から作り、指名も増えた"],
      growth: ["忙しい日に、後輩への声かけが少なくなっていた", "アートの工程で時間を使い、施術が予定より15分延びた", "消毒チェック表に記入もれが1回あった"],
      talk: ["冬の定額デザインの提案を任せるか相談する", "忙しい日の、後輩へのフォローの仕方を話す", "アートの時間配分を一緒に見直す"] },
    y1: HARUKA_Y, all: HARUKA_Y },
  "みお": {
    m1: { n: 4, overview: "この1か月は、接客と練習への姿勢で良い記録があります。オフの時間と電話での説明が課題です。",
      strengths: ["明るい声かけが、口コミで名前を挙げて褒められた", "練習会で、マグネットの練習を自分から希望した"],
      growth: ["オフに時間がかかり、次のお客様を5分お待たせした", "予約の電話で、キャンセル規定の説明が抜けた"],
      talk: ["オフの手順を一緒に確認し、練習の時間を取る", "電話で説明する項目のメモを用意する"] },
    m3: { n: 7, overview: "この3か月で、ケアのチェックに合格し、ワンカラーを1人で担当できるようになりました。オフの時間と電話での説明が、次に身につけたい点です。",
      strengths: ["ケアのチェックに合格し、ワンカラーを1人で担当できるようになった", "明るい声かけが、口コミで名前を挙げて褒められた", "練習会で、マグネットの練習を自分から希望した"],
      growth: ["オフに時間がかかり、次のお客様を5分お待たせした", "予約の電話で、キャンセル規定の説明が抜けた", "ケアの仕上がりにムラがあった（その後、チェックに合格）"],
      talk: ["オフの手順を一緒に確認し、練習の時間を取る", "電話で説明する項目のメモを用意する", "マグネットの練習の進み具合を聞く"] },
    m6: MIO_ALL, y1: MIO_ALL, all: MIO_ALL }
};
function demoSum(name, k, notes) {
  const d = (DEMO_STAFF_SUM[name] || {})[k];
  if (!d) return null;
  return { overview: d.overview, strengths: d.strengths.slice(), growth: d.growth.slice(), talk: d.talk.slice(), madeAt: Date.now(), basedOn: d.n, sig: notes.length === d.n ? sigOf(notes) : "demo" };
}
function sampleStaff() {
  const t = todayStr(), now = Date.now();
  const N = (n, kind, text) => ({ id: vid(), date: addDays(t, n), kind, text });
  const list = [
    { id: "staff0", name: "はるか", role: "ネイリスト・3年目", createdAt: now, summaries: {}, notes: [
      N(-330, "memo", "2年目の振り返り面談。この1年は、指名を増やすことと、アートの幅を広げることを目標にした。"),
      N(-290, "good", "手書きアートの講習に自費で参加し、学んだ内容を店内で共有してくれた。"),
      N(-240, "issue", "予約の入力ミスで、お客様の来店時間が30分ずれた。"),
      N(-200, "good", "予約を入れたあとに読み上げて確認するようになり、入力ミスがなくなった。"),
      N(-160, "good", "夏の定額デザインを3つ考えてくれた。そのうち1つが、月でいちばん選ばれた。"),
      N(-120, "issue", "忙しい日に、後輩への声かけが少なくなっていた。"),
      N(-75, "good", "新人のみおさんに、オフの手順を自分から教えていた。"),
      N(-45, "good", "新規のお客様のカウンセリングが丁寧だった。希望を3つに整理して確認していた。"),
      N(-26, "issue", "施術が予定より15分延びた。アートの工程で時間を使いすぎている。"),
      N(-22, "good", "Instagramのリール台本を自分から作ってくれた。保存数が普段より多かった。"),
      N(-12, "good", "指名のお客様が今月2人増えた。"),
      N(-5, "issue", "片付けのあと、消毒チェック表に記入もれが1回あった。")] },
    { id: "staff1", name: "みお", role: "ネイリスト・1年目", createdAt: now + 1, summaries: {}, notes: [
      N(-125, "memo", "入社。まずはケアとオフの練習から始める。"),
      N(-95, "good", "道具の準備と片付けを、言われる前に進めてくれる。"),
      N(-70, "issue", "ケアの仕上がりにムラがあり、やり直しが1回あった。"),
      N(-50, "memo", "ケアのチェックに合格。ワンカラーの練習を始めた。"),
      N(-35, "memo", "入社3か月。ワンカラーは1人で担当できるようになった。"),
      N(-27, "good", "お客様への声かけが明るい。口コミで名前を挙げて褒められた。"),
      N(-18, "issue", "オフに時間がかかり、次のお客様を5分お待たせした。"),
      N(-9, "good", "練習会で、マグネットの練習を自分から希望した。"),
      N(-2, "issue", "予約の電話で、キャンセル規定の説明が抜けた。")] }
  ];
  const h0 = list[0];
  h0.summaries.m3 = demoSum(h0.name, "m3", notesIn(h0, "m3"));
  return list;
}
const getStaff = id => { const m = S.staff.find(x => x.id === id); return m ? JSON.parse(JSON.stringify(m)) : null; };
function cleanStaff(m) {
  const sums = {};
  for (const p of PERIODS) { const v = getSum(m, p.k); if (v) sums[p.k] = v; }
  return {
    name: String(m.name || "").slice(0, 30), role: String(m.role || "").slice(0, 30),
    notes: (m.notes || []).map(n => ({ id: n.id, date: n.date, kind: KIND[n.kind] ? n.kind : "memo", text: String(n.text || "").slice(0, 1000) })),
    summaries: sums, createdAt: m.createdAt || Date.now(), updatedAt: Date.now()
  };
}
async function saveStaff(m) {
  const body = cleanStaff(m), row = Object.assign({ id: m.id }, body);
  const i = S.staff.findIndex(x => x.id === m.id);
  if (i >= 0) S.staff[i] = row; else S.staff.push(row);
  renderStaff();
  if (S.mode !== "db" || !S.staffCol) return;
  await queueWrite("s:" + m.id, () => S.staffCol.doc(m.id).set(body));
}
async function removeStaff(id) {
  S.staff = S.staff.filter(x => x.id !== id);
  if (S.staffSel === id) { S.staffSel = null; $("#staffwrap").classList.remove("has-sel"); }
  renderStaff();
  if (S.mode !== "db" || !S.staffCol) return;
  await queueWrite("s:" + id, () => S.staffCol.doc(id).delete());
}
const staffSorted = () => [...S.staff].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
const lastNote = m => (m.notes || []).map(n => n.date).filter(d => parse(d)).sort().pop() || null;
function resetNoteForm() {
  const t = todayStr();
  $("#sn-date").value = t; $("#sn-date").max = t; $("#sn-kind").value = "good"; $("#sn-text").value = "";
  $("#sn-err").textContent = ""; $("#sn-status").textContent = "";
}
function selectStaff(id) {
  if (S.staffSel !== id) resetNoteForm();
  S.staffSel = id;
  $("#staffwrap").classList.toggle("has-sel", !!id);
  renderStaff();
  if (id && window.matchMedia("(max-width: 860px)").matches) window.scrollTo(0, 0);
}
function staffAutoSelect() {
  if (S.staffSel || !S.staff.length) return;
  if (!window.matchMedia("(min-width: 861px)").matches) return;
  S.staffSel = staffSorted()[0].id;
  resetNoteForm();
  $("#staffwrap").classList.add("has-sel");
}
async function addStaff() {
  const inp = $("#st-new"), err = $("#st-add-err"), name = inp.value.trim();
  err.textContent = "";
  if (!name) { err.textContent = "呼び名を入れてください。"; return; }
  if (S.loading) { err.textContent = "読み込み中です。少し待ってから、もう一度押してください。"; return; }
  const m = { id: S.staffCol ? S.staffCol.doc().id : "m" + vid(), name, role: "", notes: [], summaries: {}, createdAt: Date.now() };
  try { const p = saveStaff(m); inp.value = ""; selectStaff(m.id); await p; } catch (e) { err.textContent = dbErr(e); }
}
async function saveNote() {
  const id = S.staffSel, err = $("#sn-err"), st = $("#sn-status");
  err.textContent = ""; st.textContent = "";
  const date = $("#sn-date").value, kind = $("#sn-kind").value, text = $("#sn-text").value.trim();
  if (!parse(date)) { err.textContent = "日付を選んでください。"; return; }
  if (date > todayStr()) { err.textContent = "先の日付は選べません。"; return; }
  if (!text) { err.textContent = "内容を入れてください。"; return; }
  const m = getStaff(id);
  if (!m) { err.textContent = "スタッフが見つかりません。"; return; }
  m.notes = m.notes || [];
  m.notes.push({ id: vid(), date, kind, text });
  try { const p = saveStaff(m); $("#sn-text").value = ""; st.textContent = "記録しました。"; await p; } catch (e) { err.textContent = dbErr(e); }
}
function staffPrompt(m, pk) {
  const start = periodStart(pk), p = periodOf(pk);
  const notes = notesIn(m, pk).sort((a, b) => (a.date || "").localeCompare(b.date || "")).slice(-60);
  return [
    "あなたはネイルサロンのオーナーの記録整理係です。オーナーがスタッフについて書いた記録を読んで、面談の準備に使う「まとめ」を作ってください。",
    `スタッフ：${m.name}${m.role ? "（" + m.role + "）" : ""}`,
    `対象の期間：${start ? `直近${p.label}（${start}〜${todayStr()}）` : "すべての記録"}`,
    "記録（古い順）：",
    ...notes.map(n => `- ${n.date}［${KIND[n.kind] || "メモ"}］${String(n.text || "").slice(0, 400)}`),
    "",
    "ルール：",
    "- 記録に書いてあることだけを使う。推測で足さない。性格や能力を決めつけない。",
    "- 良かった点と課題の両方を、記録の内容に沿って公平に書く。",
    "- 期間の中で変化があれば（できるようになったこと、直ったこと）、記録にある範囲でふれる。",
    "- 体調・家庭の事情など、個人的なことは書かない。",
    "- 給与・昇給・契約・処分についての判断や提案は書かない。",
    "- 短く、やさしい日本語で。",
    "次のJSONだけを返す：",
    '{"overview":"この期間の全体のまとめ（1〜2文）","strengths":["良かった点（最大3つ）"],"growth":["これから伸ばしたい点（最大3つ）"],"talk":["次の面談で話すこと（最大3つ）"]}'
  ].join("\n");
}
async function makeStaffSummary(id) {
  if (S.staffBusy) return;
  const m = getStaff(id), pk = S.staffPeriod;
  if (!m) return;
  const inRange = notesIn(m, pk);
  if (!inRange.length) return;
  if (!aiReal()) return;
  S.staffBusy = true; S.staffFor = id; S.staffCtl = new AbortController();
  S.staffStatus = "Claudeがまとめています…（30秒ほどかかることがあります）";
  renderStaffDetail();
  let sum = null;
  try {
    const r = await S.sample.json(staffPrompt(m, pk), { signal: S.staffCtl.signal });
    sum = { overview: asStr(r && r.overview), strengths: asList(r && r.strengths, 3), growth: asList(r && r.growth, 3), talk: asList(r && r.talk, 3), madeAt: Date.now(), basedOn: inRange.length, sig: sigOf(inRange) };
  } catch (e) {
    S.staffStatus = aiErr(e);
    disableAiIf(e);
  }
  S.staffBusy = false; S.staffCtl = null;
  if (sum) {
    const m2 = getStaff(id);
    if (m2) {
      m2.summaries = Object.assign({}, m2.summaries, { [pk]: sum }); S.staffStatus = "まとめを作りました。";
      try { await saveStaff(m2); } catch (e) { S.staffStatus = dbErr(e); }
    }
  }
  renderStaffDetail();
}
const bul = arr => (arr && arr.length ? h("ul", { class: "bul" }, arr.map(t => h("li", { text: t }))) : h("span", { text: "—" }));

function renderStaffList() {
  const all = staffSorted(), ul = $("#st-list"), ym = todayStr().slice(0, 7);
  ul.textContent = "";
  $("#st-all").textContent = String(all.length);
  $("#st-month").textContent = String(all.reduce((a, m) => a + (m.notes || []).filter(n => (n.date || "").startsWith(ym)).length, 0));
  if (S.loading) { ul.append(h("li", { class: "hint", text: "読み込み中…" })); $("#st-empty").hidden = true; return; }
  for (const m of all) {
    const last = lastNote(m), n = (m.notes || []).length;
    ul.append(h("li", null, h("button", { class: "ci", type: "button", "aria-current": m.id === S.staffSel ? "true" : null, onclick: () => selectStaff(m.id) },
      h("span", { class: "cn", text: m.name || "（名前なし）" }), h("span", { class: "pill few", text: `記録 ${n}件` }),
      h("span", { class: "cs", text: `${m.role || "役割は未記入"}${last ? "・最終 " + mdw(last) : ""}` }))));
  }
  $("#st-empty").hidden = all.length > 0;
}
function renderStaffDetail() {
  const m = S.staff.find(x => x.id === S.staffSel);
  $("#sd-none").hidden = !!m;
  $("#sd-main").hidden = !m;
  if (!m) return;
  const notes = m.notes || [], last = lastNote(m);
  const cnt = k => notes.filter(n => n.kind === k).length;

  const head = $("#sd-head");
  head.textContent = "";
  const role = h("input", { type: "text", id: "sd-role", value: m.role || "", maxlength: "30", placeholder: "例：ネイリスト・3年目" });
  role.addEventListener("change", () => { const mm = getStaff(m.id); if (!mm) return; mm.role = role.value.trim(); saveStaff(mm).catch(e => banner(dbErr(e))); });
  head.append(h("div", { class: "dhead" }, h("h2", { text: m.name || "（名前なし）" }),
      h("div", { class: "row" }, delBtn("このスタッフを削除", () => removeStaff(m.id).catch(e => banner(dbErr(e)))))),
    h("div", { class: "field", style: "max-width:320px;margin-top:8px" }, h("label", { for: "sd-role", text: "役割・年次" }), role));

  const stats = $("#sd-stats");
  stats.textContent = "";
  stats.append(stat("記録の数", `${notes.length}件`, last ? `最終 ${mdw(last)}` : "まだ記録がありません"),
    stat("良かった点", `${cnt("good")}件`, null), stat("気になった点", `${cnt("issue")}件`, cnt("memo") ? `ほかにメモ ${cnt("memo")}件` : null));

  const sc = $("#sd-sum");
  sc.textContent = "";
  const pk = S.staffPeriod, per = periodOf(pk), start = periodStart(pk), inRange = notesIn(m, pk);
  const s = getSum(m, pk), busy = S.staffBusy && S.staffFor === m.id;
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "まとめる期間" }, PERIODS.map(p => {
    const inp = h("input", { type: "radio", name: "speriod", value: p.k, id: "sp-" + p.k, checked: p.k === pk, disabled: S.staffBusy });
    inp.addEventListener("change", () => {
      if (!inp.checked) return;
      S.staffPeriod = p.k; S.staffStatus = "";
      try { localStorage.setItem(PERIOD_KEY, p.k); } catch (e) {}
      renderStaffDetail();
    });
    return h("label", null, inp, h("span", { text: p.label }));
  }));
  const btn = h("button", { class: "btn primary", type: "button", disabled: !inRange.length || S.staffBusy || !aiCan() }, busy ? "まとめています…" : s ? "まとめを作り直す" : "Claudeでまとめる");
  btn.addEventListener("click", () => makeStaffSummary(m.id));
  sc.append(h("h3", { class: "h3", text: "記録のまとめ" }),
    h("p", { class: "hint", style: "margin-top:0", text: "選んだ期間の記録を、面談の準備用にClaudeがまとめます。評価や待遇を決めるのは人です。" }),
    h("p", { class: "seglabel", text: "まとめる期間" }), seg,
    h("p", { class: "hint", text: `${start ? `直近${per.label}（${fmtYMD(start)}〜${fmtYMD(todayStr())}）` : "すべての記録"}・記録 ${inRange.length}件` }),
    h("div", { class: "row" }, btn,
      busy ? h("button", { class: "btn ghost", type: "button", onclick: () => S.staffCtl && S.staffCtl.abort() }, "止める") : null,
      h("span", { class: "hint", role: "status", text: S.staffFor === m.id ? S.staffStatus : "" })));
  if (!inRange.length) sc.append(h("p", { class: "hint", text: notes.length ? "この期間の記録はありません。期間を広げるか、記録を書いてください。" : "記録を1件以上書くと、まとめられます。" }));
  else if (!aiCan() && !S.loading) sc.append(h("p", { class: "hint", text: NO_AI }));
  if (s) {
    if (s.sig !== sigOf(inRange)) sc.append(h("p", { class: "note", text: "このまとめの後に、この期間の記録が変わっています。作り直すと最新になります。" }));
    sc.append(h("dl", { class: "plist" },
      prow("全体", h("span", { text: s.overview || "—" })),
      prow("良かった点", bul(s.strengths)),
      prow("伸ばしたい点", bul(s.growth)),
      prow("次の面談で話すこと", bul(s.talk))),
      h("p", { class: "hint", text: `${fmtTime(s.madeAt)} に作成・記録${s.basedOn || 0}件から` }));
  }

  const hist = $("#sd-hist");
  hist.textContent = "";
  const ns = [...notes].reverse().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const card = h("div", { class: "card" }, h("h3", { class: "h3", text: `これまでの記録（${ns.length}件）` }));
  if (!ns.length) card.append(h("p", { class: "hint", text: "まだ記録がありません。上のフォームから書いてください。" }));
  for (const n of ns) {
    card.append(h("div", { class: "visit" },
      h("div", { class: "vh" },
        h("div", null, h("span", { class: "vd", text: parse(n.date) ? ymdw(n.date) : n.date }), h("span", { class: "pill " + (KIND_PILL[n.kind] || "few"), style: "margin-left:8px", text: KIND[n.kind] || "メモ" })),
        delBtn("削除", () => { const mm = getStaff(m.id); if (!mm) return; mm.notes = mm.notes.filter(x => x.id !== n.id); saveStaff(mm).catch(e => banner(dbErr(e))); })),
      h("p", { class: "ntext", text: n.text })));
  }
  hist.append(card);
}
function renderHomeStaff() {
  const card = $("#h-staff-card");
  if (!card) return;
  card.hidden = S.role !== "admin";
  if (card.hidden) return;
  const ul = $("#h-staff");
  ul.textContent = "";
  if (!S.staff.length) ul.append(h("li", { class: "hint", text: "スタッフを追加すると、ここに記録の数が出ます。" }));
  for (const m of staffSorted()) {
    const last = lastNote(m);
    ul.append(h("li", null, h("button", { class: "ci", type: "button", onclick: () => { go("staff"); selectStaff(m.id); } },
      h("span", { class: "cn", text: m.name || "（名前なし）" }), h("span", { class: "pill few", text: `記録 ${(m.notes || []).length}件` }),
      h("span", { class: "cs", text: `${m.role || "役割は未記入"}${last ? "・最終 " + mdw(last) : ""}` }))));
  }
}
function renderStaff() { renderStaffList(); renderStaffDetail(); renderHomeStaff(); refreshStaffOptions(); }
async function addSampleStaff() {
  const err = $("#st-add-err");
  err.textContent = "";
  if (!S.staffCol) return;
  const have = new Set(S.staff.map(m => m.name));
  const list = sampleStaff().filter(m => !have.has(m.name));
  if (!list.length) { err.textContent = "サンプルのスタッフはもう入っています。"; return; }
  try {
    for (const m of list) await saveStaff(Object.assign({}, m, { id: S.staffCol.doc().id }));
    staffAutoSelect();
    renderStaff();
  } catch (e) { err.textContent = dbErr(e); }
}
function initStaff() {
  try { const pk = localStorage.getItem(PERIOD_KEY); if (PERIODS.some(p => p.k === pk)) S.staffPeriod = pk; } catch (e) {}
  resetNoteForm();
  $("#st-add").addEventListener("click", addStaff);
  $("#st-new").addEventListener("keydown", e => { if (e.key === "Enter") addStaff(); });
  $("#st-back").addEventListener("click", () => selectStaff(null));
  $("#sn-save").addEventListener("click", saveNote);
  $("#st-samples").addEventListener("click", addSampleStaff);
}

/* ========== 担当者 ========== */
const OWNER = "オーナー";
const DEMO_ASSIGN = { "みさき様": "はるか", "Y・K様": OWNER, "あやの様": "はるか", "R様": OWNER, "ちひろ様": "はるか", "T・M様": "みお", "まい様": OWNER, "S様": OWNER };
function staffNames() {
  const out = [OWNER];
  const src = S.role === "admin" ? staffSorted().map(m => m.name) : S.memberNames;
  for (const n0 of src) { const n = String(n0 || "").trim(); if (n && !out.includes(n)) out.push(n); }
  return out;
}
function fillStaffSelect(sel, value, emptyLabel) {
  if (!sel) return;
  const names = staffNames(), v = value || "";
  if (v && !names.includes(v)) names.push(v);
  sel.textContent = "";
  sel.append(h("option", { value: "" }, emptyLabel), ...names.map(n => h("option", { value: n }, n)));
  sel.value = v;
}
const shopLine = () => [P.shop.trim(), P.staff ? "担当：" + P.staff : ""].filter(Boolean).join("｜");
function setVisitStaffDefault() {
  const c = S.customers.find(x => x.id === S.sel);
  fillStaffSelect($("#v-staff"), c ? c.staff || "" : "", "未設定");
}
function refreshStaffOptions() {
  fillStaffSelect($("#p-staff"), P.staff, "指定なし（お店全体）");
  fillStaffSelect($("#v-staff"), $("#v-staff").value, "未設定");
  fillStaffSelect($("#cust-filter"), $("#cust-filter").value, "担当者：すべて");
  fillStaffSelect($("#bk-staff"), $("#bk-staff").value, "指定なし");
  const cs = $("#c-staff");
  if (cs) fillStaffSelect(cs, cs.value, "未設定");
}
function custStaffField(c) {
  const sel = h("select", { id: "c-staff" });
  fillStaffSelect(sel, c.staff || "", "未設定");
  sel.addEventListener("change", () => {
    const cc = getCust(c.id);
    if (!cc) return;
    cc.staff = sel.value;
    fillStaffSelect($("#v-staff"), sel.value, "未設定");
    saveCustomer(cc).catch(e => { $("#v-err").textContent = dbErr(e); });
  });
  return h("div", { class: "field", style: "max-width:320px;margin-top:8px" }, h("label", { for: "c-staff", text: "担当者" }), sel);
}
function initAssign() {
  refreshStaffOptions();
  $("#p-staff").addEventListener("change", e => { P.staff = e.target.value; scheduleDraw(); saveSettings(); });
  $("#cust-filter").addEventListener("change", renderList);
}

/* ========== 予約台帳 ========== */
// 予約は1件ずつ保存します（kind: booking）。営業時間は hours/main（オーナーが変更）。
// ホットペッパーを使うお店では SALON BOARD が元で、ここはそれを写した台帳です。
const BK_SRC = ["LINE", "ホットペッパー", "電話", "Instagram", "店頭", "その他"];
const BK_DURS = [30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240];
const BK_GAPS = [0, 10, 15, 20, 30];
const BK_LOOKBACK = 91; // 何日前の予約まで読み込むか
const BK = { list: [], col: null, hoursRef: null, hours: null, hoursSaved: false, from: todayStr(), loadFrom: addDays(todayStr(), -BK_LOOKBACK), loaded: false, edit: null, armed: "" };
const toMin = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ""); return m ? +m[1] * 60 + +m[2] : null; };
const fromMin = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const durLabel = n => (n < 60 ? `${n}分` : `${Math.floor(n / 60)}時間${n % 60 ? `${n % 60}分` : ""}`);
const bkEnd = b => toMin(b.start) + (b.dur || 0);

function defaultHours() {
  // T0 の営業時間（例：10:00-19:00）が書いてあれば、それを初めの値にします
  const m = /(\d{1,2})[:：](\d{2})\s*[-〜~～ー]\s*(\d{1,2})[:：](\d{2})/.exec(normalize(String(TP.t0.hours || "")));
  const open = m ? `${pad(+m[1])}:${m[2]}` : "10:00", close = m ? `${pad(+m[3])}:${m[4]}` : "19:00";
  return { week: WD.map(() => ({ open, close, off: false })), slotDur: 90, gap: 0, seats: 1 };
}
function cleanHours(o) {
  const d = defaultHours(), src = o || {};
  const week = WD.map((_, i) => {
    const w = (Array.isArray(src.week) && src.week[i]) || d.week[i];
    return { open: toMin(w.open) != null ? w.open : d.week[i].open, close: toMin(w.close) != null ? w.close : d.week[i].close, off: !!w.off };
  });
  return {
    week,
    slotDur: BK_DURS.includes(+src.slotDur) ? +src.slotDur : d.slotDur,
    gap: BK_GAPS.includes(+src.gap) ? +src.gap : d.gap,
    seats: Math.min(5, Math.max(1, Math.round(+src.seats) || 1))
  };
}
const hours = () => BK.hours || defaultHours();
function cleanBk(b) {
  const name = String(b.name || "").trim().slice(0, 30);
  const c = name ? S.customers.find(x => (x.name || "").trim() === name) : null;
  return {
    date: b.date, start: b.start, dur: BK_DURS.includes(+b.dur) ? +b.dur : 60,
    name, cust: c ? c.id : "", menu: String(b.menu || "").trim().slice(0, 60), staff: String(b.staff || "").slice(0, 30),
    src: BK_SRC.includes(b.src) ? b.src : "その他", memo: String(b.memo || "").trim().slice(0, 100),
    createdAt: b.createdAt || Date.now(), updatedAt: Date.now()
  };
}
const dayList = date => BK.list.filter(b => b.date === date).sort((a, b) => (a.start || "").localeCompare(b.start || ""));

/** その日の、重なっている予約の id と理由。 */
function clashes(date, list) {
  const H = hours(), bs = (list || dayList(date)).filter(b => toMin(b.start) != null), out = new Map();
  const add = (id, why) => { if (!out.has(id)) out.set(id, why); };
  const over = (a, b) => toMin(a.start) < bkEnd(b) + H.gap && toMin(b.start) < bkEnd(a) + H.gap;
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], b = bs[j];
    if (over(a, b) && a.staff && a.staff === b.staff) { add(a.id, `${a.staff}さんの予約が重なっています`); add(b.id, `${b.staff}さんの予約が重なっています`); }
  }
  // 同時に受けられる人数を超えていないか（いちばん混むのは、どれかの予約が始まる時刻）
  for (const a of bs) {
    const t = toMin(a.start), on = bs.filter(b => toMin(b.start) <= t && t < bkEnd(b) + H.gap);
    if (on.length > H.seats) on.forEach(b => add(b.id, H.seats === 1 ? "ほかの予約と時間が重なっています" : `同時に${on.length}件になります（受けられるのは${H.seats}人）`));
  }
  return out;
}
/** 営業時間の外か、定休日か。 */
function outOfHours(b) {
  const w = hours().week[parse(b.date).getDay()], s = toMin(b.start);
  if (w.off) return "定休日の予約です";
  if (s < toMin(w.open) || bkEnd(b) > toMin(w.close)) return `営業時間（${w.open}〜${w.close}）の外にかかっています`;
  return "";
}
/** その日の空き枠（開始時刻の分）。定休日は null。 */
function freeSlots(date) {
  const H = hours(), d = parse(date);
  if (!d) return [];
  const w = H.week[d.getDay()];
  if (w.off) return null;
  const today = todayStr();
  if (date < today) return [];
  const close = toMin(w.close), dur = H.slotDur, gap = H.gap;
  let t = toMin(w.open);
  if (date === today) { const n = new Date(), now = n.getHours() * 60 + n.getMinutes(); t = Math.max(t, Math.ceil(now / 15) * 15); }
  const bs = dayList(date).filter(b => toMin(b.start) != null).map(b => [toMin(b.start), bkEnd(b) + gap]);
  const out = [];
  while (t + dur <= close && out.length < 12) {
    const busy = bs.filter(([s, e]) => s < t + dur + gap && t < e).length;
    if (busy < H.seats) { out.push(t); t += dur + gap; } else t += 15;
  }
  return out;
}
/** 今日から n 日分の空き枠を「11/20(木) 10:00、14:30 ／ …」の形で。 */
function ledgerSlotsText(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const ds = addDays(todayStr(), i), fs = freeSlots(ds);
    if (fs && fs.length) out.push(`${mdw(ds)} ${fs.slice(0, 8).map(fromMin).join("、")}`);
  }
  return out.join(" ／ ");
}
/** 投稿画像の予約表に、台帳の空き枠を入れます。 */
function slotsFromBook() {
  const note = $("#slots-book-note");
  if (!BK.loaded) { note.textContent = "予約台帳を読み込んでいます。少し待ってから押してください。"; return; }
  for (const d of P.days) {
    const fs = freeSlots(d.date);
    if (fs === null) { d.state = "off"; d.slots = ""; }
    else if (!fs.length) { d.state = "full"; d.slots = ""; }
    else { d.state = "open"; d.slots = fs.slice(0, 8).map(fromMin).join(" "); }
  }
  renderDays(); scheduleDraw(); renderHome();
  note.textContent = BK.hoursSaved ? "予約台帳の空き枠を入れました。" : "空き枠を入れました。営業時間がまだ保存されていないので、予約タブで確かめてください。";
}

/* ---------- 予約の入力 ---------- */
function fillBkForm(b) {
  const H = hours();
  $("#bk-date").value = b ? b.date : ($("#bk-date").value || todayStr());
  $("#bk-start").value = b ? b.start : "";
  $("#bk-dur").value = String(b ? b.dur : H.slotDur);
  $("#bk-name").value = b ? b.name : "";
  $("#bk-menu").value = b ? b.menu : "";
  fillStaffSelect($("#bk-staff"), b ? b.staff : "", "指定なし");
  $("#bk-src").value = b ? b.src : "LINE";
  $("#bk-memo").value = b ? b.memo : "";
  $("#bk-err").textContent = ""; $("#bk-warn").hidden = true; BK.armed = "";
  $("#bk-form-title").textContent = b ? "予約を直す" : "予約を入れる";
  $("#bk-save").textContent = b ? "直して保存" : "予約を入れる";
  $("#bk-cancel").hidden = !b;
}
function readBkForm() {
  return { date: $("#bk-date").value, start: $("#bk-start").value, dur: +$("#bk-dur").value, name: $("#bk-name").value, menu: $("#bk-menu").value,
    staff: $("#bk-staff").value, src: $("#bk-src").value, memo: $("#bk-memo").value };
}
function editBk(id) {
  const b = BK.list.find(x => x.id === id);
  if (!b) return;
  BK.edit = id;
  fillBkForm(b);
  renderBook();
  $("#bk-form").scrollIntoView({ block: "start", behavior: "smooth" });
}
function stopEdit() { BK.edit = null; fillBkForm(null); renderBook(); }
async function saveBk() {
  const f = readBkForm(), err = $("#bk-err"), warn = $("#bk-warn"), st = $("#bk-status");
  err.textContent = ""; st.textContent = "";
  if (!parse(f.date)) { err.textContent = "日付を選んでください。"; return; }
  if (toMin(f.start) == null) { err.textContent = "開始の時間を入れてください。"; return; }
  if (!f.name.trim()) { err.textContent = "お客様の呼び名を入れてください（例：A様）。"; return; }
  const id = BK.edit || (BK.col ? BK.col.doc().id : vid());
  const old = BK.list.find(x => x.id === id);
  const body = cleanBk(Object.assign({}, f, { createdAt: old && old.createdAt }));
  // 重なり・営業時間外は、知らせてからもう一度押してもらう
  const me = Object.assign({ id }, body);
  const why = clashes(f.date, dayList(f.date).filter(b => b.id !== id).concat([me])).get(id) || outOfHours(me);
  const key = JSON.stringify(body.date + body.start + body.dur + body.staff);
  if (why && BK.armed !== key) {
    BK.armed = key;
    warn.textContent = `${why}。このまま入れる場合は、もう一度「${$("#bk-save").textContent}」を押してください。`;
    warn.hidden = false;
    return;
  }
  BK.armed = ""; warn.hidden = true;
  const i = BK.list.findIndex(x => x.id === id);
  if (i >= 0) BK.list[i] = me; else BK.list.push(me);
  const wasEdit = !!BK.edit;
  BK.edit = null;
  BK.from = weekStartFor(body.date);
  fillBkForm(null);
  $("#bk-date").value = body.date;
  renderBook(); renderHome();
  st.textContent = wasEdit ? "直しました。" : `${mdw(body.date)} ${body.start} ${body.name} を入れました。`;
  try { await queueWrite("bk-" + id, () => BK.col.doc(id).set(body)); }
  catch (e) { err.textContent = dbErr(e); st.textContent = ""; }
}
async function removeBk(id) {
  BK.list = BK.list.filter(x => x.id !== id);
  if (BK.edit === id) stopEdit();
  renderBook(); renderHome();
  try { await queueWrite("bk-" + id, () => BK.col.doc(id).delete()); }
  catch (e) { $("#bk-err").textContent = dbErr(e); }
}

/* ---------- 一覧 ---------- */
// 表示する7日の最初の日。今日より前に戻れるのは、読み込んだ範囲まで
function weekStartFor(date) {
  if (date >= BK.from && date <= addDays(BK.from, 6)) return BK.from;
  const n = Math.floor(diffDays(todayStr(), date) / 7);
  return addDays(todayStr(), n * 7);
}
function freeLabel(date) {
  const fs = freeSlots(date);
  if (fs === null) return { t: "定休日", k: "few" };
  if (date < todayStr()) return { t: "", k: "" };
  if (!fs.length) return { t: "満席", k: "late" };
  return { t: `空き ${fs.length}枠`, k: "later", list: fs.map(fromMin).join("・") };
}
function bkItem(b, why) {
  const c = b.cust && S.customers.find(x => x.id === b.cust);
  const sub = [b.menu, b.staff ? `担当 ${b.staff}` : "", b.memo].filter(Boolean).join("・");
  const acts = h("div", { class: "bka" },
    c ? h("button", { class: "btn ghost sm", type: "button", onclick: () => { go("karte"); select(c.id); } }, "カルテ") : null,
    h("button", { class: "btn ghost sm", type: "button", onclick: () => editBk(b.id) }, "直す"),
    delBtn("取消", () => removeBk(b.id)));
  return h("li", { class: "bk" + (why ? " clash" : "") + (BK.edit === b.id ? " editing" : "") },
    h("div", { class: "bkt", text: `${b.start}〜${fromMin(bkEnd(b))}` }),
    h("div", { class: "bkm" }, h("b", { text: b.name || "（名前なし）" }), " ", h("span", { class: "pill " + (b.src === "ホットペッパー" ? "soon" : "few"), text: b.src }),
      sub ? h("span", { class: "cs", text: sub }) : null),
    acts,
    why ? h("div", { class: "bkw", text: "⚠ " + why }) : null);
}
function renderBook() {
  const wrap = $("#bk-days");
  if (!wrap) return;
  const from = BK.from, to = addDays(from, 6), t = todayStr();
  $("#bk-range").textContent = `${mdw(from)}〜${mdw(to)}`;
  $("#bk-prev").disabled = addDays(from, -7) < BK.loadFrom;
  $("#bk-today").disabled = from === t;
  wrap.textContent = "";
  if (!BK.loaded) { wrap.append(h("p", { class: "hint", text: "読み込み中…" })); return; }
  for (let i = 0; i < 7; i++) {
    const ds = addDays(from, i), w = wd(ds), list = dayList(ds), cl = clashes(ds, list), fl = freeLabel(ds);
    const add = h("button", { class: "btn ghost sm", type: "button", onclick: () => { if (BK.edit) stopEdit(); $("#bk-date").value = ds; $("#bk-start").focus(); $("#bk-form").scrollIntoView({ block: "start", behavior: "smooth" }); } }, "＋ 予約");
    wrap.append(h("div", { class: "bday" + (ds === t ? " today" : "") },
      h("div", { class: "bdh" },
        h("span", { class: "dlabel" }, h("span", { class: "dmd", text: md(ds) }), h("span", { class: "dwd" + (w === "土" ? " sat" : w === "日" ? " sun" : ""), text: w + (ds === t ? "・今日" : "") })),
        fl.t ? h("span", { class: "pill " + fl.k, text: fl.t }) : null,
        h("span", { class: "free", text: fl.list || "" }),
        ds >= t ? add : null),
      list.length ? h("ul", { class: "cl" }, list.map(b => bkItem(b, cl.get(b.id) || outOfHours(b)))) : h("p", { class: "hint", style: "margin:0", text: "予約はありません。" })));
  }
}

/* ---------- 営業時間 ---------- */
function renderHours() {
  const H = hours(), owner = S.role === "admin", wk = $("#bk-week");
  wk.textContent = "";
  // 月曜から並べる
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    const w = H.week[i], dis = !owner;
    const o = h("input", { type: "time", id: `bh-o${i}`, value: w.open, step: "900", disabled: dis || w.off });
    const c = h("input", { type: "time", id: `bh-c${i}`, value: w.close, step: "900", disabled: dis || w.off });
    const off = h("input", { type: "checkbox", id: `bh-x${i}`, checked: w.off, disabled: dis });
    off.addEventListener("change", () => { o.disabled = c.disabled = off.checked; });
    wk.append(h("div", { class: "hrow" },
      h("span", { class: "wdl dwd" + (i === 6 ? " sat" : i === 0 ? " sun" : ""), text: WD[i] }),
      h("label", { class: "sr-only", for: `bh-o${i}`, text: `${WD[i]}曜の開店` }), o, h("span", { "aria-hidden": "true", text: "〜" }),
      h("label", { class: "sr-only", for: `bh-c${i}`, text: `${WD[i]}曜の閉店` }), c,
      h("label", { class: "off", for: `bh-x${i}` }, off, "定休")));
  }
  for (const [id, v] of [["bk-slotdur", H.slotDur], ["bk-gap", H.gap], ["bk-seats", H.seats]]) { $("#" + id).value = String(v); $("#" + id).disabled = !owner; }
  $("#bk-hours-row").hidden = !owner;
  $("#bk-hours-hint").textContent = owner
    ? (BK.hoursSaved ? "空き枠は「1枠の長さ」の予約が入る時間を、早い順に出します。投稿画像の予約表と、テンプレートのT6に使います。" : "まだ保存されていません。営業時間を確かめて「営業時間を保存」を押してください。")
    : "営業時間は、オーナーだけが変更できます。";
}
async function saveHours() {
  const err = $("#bk-hours-err"), st = $("#bk-hours-status");
  err.textContent = ""; st.textContent = "";
  const week = WD.map((_, i) => ({ open: $(`#bh-o${i}`).value, close: $(`#bh-c${i}`).value, off: $(`#bh-x${i}`).checked }));
  const bad = week.findIndex(w => !w.off && !(toMin(w.open) != null && toMin(w.close) != null && toMin(w.open) < toMin(w.close)));
  if (bad >= 0) { err.textContent = `${WD[bad]}曜の時間を確かめてください（閉店は開店より後に）。`; return; }
  const body = cleanHours({ week, slotDur: $("#bk-slotdur").value, gap: $("#bk-gap").value, seats: $("#bk-seats").value });
  BK.hours = body; BK.hoursSaved = true;
  renderHours(); renderBook();
  try { await BK.hoursRef.set(body); st.textContent = "保存しました。"; }
  catch (e) { err.textContent = dbErr(e); }
}

function initBook() {
  $("#bk-dur").append(...BK_DURS.map(n => h("option", { value: String(n) }, durLabel(n))));
  $("#bk-slotdur").append(...BK_DURS.map(n => h("option", { value: String(n) }, durLabel(n))));
  $("#bk-gap").append(...BK_GAPS.map(n => h("option", { value: String(n) }, n ? `${n}分` : "なし")));
  $("#bk-seats").append(...[1, 2, 3, 4, 5].map(n => h("option", { value: String(n) }, `${n}人`)));
  $("#bk-src").append(...BK_SRC.map(s => h("option", { value: s }, s)));
  fillBkForm(null);
  $("#bk-date").value = todayStr();
  $("#bk-name").addEventListener("focus", () => {
    const dl = $("#bk-names");
    dl.textContent = "";
    dl.append(...sorted().map(o => h("option", { value: o.c.name || "" })));
  });
  $("#bk-save").addEventListener("click", saveBk);
  $("#bk-cancel").addEventListener("click", stopEdit);
  ["bk-date", "bk-start", "bk-dur", "bk-staff"].forEach(id => $("#" + id).addEventListener("change", () => { BK.armed = ""; $("#bk-warn").hidden = true; }));
  $("#bk-prev").addEventListener("click", () => { BK.from = addDays(BK.from, -7); renderBook(); });
  $("#bk-next").addEventListener("click", () => { BK.from = addDays(BK.from, 7); renderBook(); });
  $("#bk-today").addEventListener("click", () => { BK.from = todayStr(); renderBook(); });
  $("#bk-hours-save").addEventListener("click", saveHours);
  $("#slots-from-book").addEventListener("click", slotsFromBook);
  renderHours();
  renderBook();
}
function renderHomeBook() {
  const ul = $("#h-book");
  if (!ul) return;
  ul.textContent = "";
  const t = todayStr(), list = dayList(t);
  if (!BK.loaded) { ul.append(h("li", { class: "hint", text: "読み込み中…" })); return; }
  if (!list.length) {
    const fs = freeSlots(t);
    ul.append(h("li", { class: "hint", text: fs === null ? "今日は定休日です。" : "今日の予約はまだありません。" }));
    return;
  }
  const cl = clashes(t, list);
  for (const b of list) {
    const prev = prevTopics(b.cust, t);
    ul.append(h("li", null, h("button", { class: "ci", type: "button", onclick: () => { BK.from = t; go("book"); editBk(b.id); } },
      h("span", { class: "cn", text: `${b.start} ${b.name}` }), h("span", { class: "pill " + (cl.has(b.id) ? "late" : "few"), text: cl.has(b.id) ? "重なり" : b.src }),
      h("span", { class: "cs", text: [b.menu, b.staff ? `担当 ${b.staff}` : "", `〜${fromMin(bkEnd(b))}`].filter(Boolean).join("・") }),
      prev ? h("span", { class: "ct", text: prev }) : null)));
  }
}
// 前回の来店（予約日より前でいちばん新しい来店）の要約にある話題を1行で。要約がない・話題がないときは出さない
function prevTopics(custId, before) {
  const c = custId && S.customers.find(x => x.id === custId);
  if (!c) return "";
  const v = (c.visits || []).filter(x => x.date < before).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const tp = v && v.summary && Array.isArray(v.summary.topics) ? v.summary.topics.filter(Boolean) : [];
  return tp.length ? `前回（${md(v.date)}）の話題：${tp.join("、")}` : "";
}

/* ========== ホーム ========== */
function go(v) { location.hash = "#" + v; route(); window.scrollTo(0, 0); }
function renderHome() {
  if (!$("#h-date")) return;
  renderHomeStaff();
  renderHomeBook();
  const t = todayStr();
  $("#h-date").textContent = `今日 ${ymdw(t)}`;
  $("#h-shop").textContent = P.shop.trim() || (TP.t0.name || "").trim() || "あなたのサロン";
  const all = sorted();
  const soon = all.filter(o => ["soon", "late"].includes(status(o.cy).k));
  let slots = 0;
  for (const d of P.days) if (d.state === "open") slots += parseSlots(d.slots).length;
  $("#h-soon-n").textContent = String(soon.length);
  $("#h-all-n").textContent = String(all.length);
  $("#h-slot-n").textContent = String(slots);

  const ul = $("#h-soon");
  ul.textContent = "";
  if (S.loading) ul.append(h("li", { class: "hint", text: "読み込み中…" }));
  else if (!soon.length) ul.append(h("li", { class: "hint", text: all.length ? "いまは、目安が近いお客様はいません。" : "カルテにお客様を追加すると、来店の目安がここに出ます。" }));
  for (const o of soon.slice(0, 4)) {
    const st = status(o.cy);
    ul.append(h("li", null, h("button", { class: "ci", type: "button", onclick: () => { go("karte"); select(o.c.id); } },
      h("span", { class: "cn", text: o.c.name || "（名前なし）" }), h("span", { class: "pill " + st.k, text: st.t }),
      h("span", { class: "cs", text: `次回の目安 ${mdw(o.cy.next)}・周期 ${o.cy.avg}日${o.c.staff ? `・担当 ${o.c.staff}` : ""}` }))));
  }

  const hd = $("#h-days");
  hd.textContent = "";
  for (const d of P.days) {
    const open = d.state === "open" && parseSlots(d.slots).length;
    hd.append(h("div", { class: "hday" }, h("b", { text: mdw(d.date) }),
      h("span", { class: open ? "open" : null, text: d.state === "full" ? "満席" : d.state === "off" ? "お休み" : open ? parseSlots(d.slots).join("・") : "—" })));
  }

  const ht = $("#h-tpl");
  if (!ht.childElementCount) {
    for (const id of ["T1", "T6", "T11", "T12"]) {
      const tp = TPLS.find(q => q.id === id);
      ht.append(h("button", { class: "tbtn", type: "button", onclick: () => { go("tpl"); selectTpl(id); } },
        h("span", { class: "tno2", text: tp.id }), h("span", { class: "tnm", text: tp.name }), h("span", { class: "tds", text: tp.desc })));
    }
  }
}

/* ========== サーバーとの通信（PWA版） ========== */
// モックの「claude.use(...)」の代わりに、このアプリのAPI（/api/...）を呼びます。
const C = { timer: null, run: 0, pending: {}, lastWrite: {}, pollers: [] };

function goLogin() { location.href = "/login"; }
// サーバーにつながらないときは、上の知らせ（StatusNotice）に確かめてもらいます
function netTrouble() { try { window.dispatchEvent(new CustomEvent("salon:net", { detail: { ok: false } })); } catch (e) {} }
function errFrom(status, d) {
  return { code: (d && d.code) || (status === 0 ? "unavailable" : "server_error"), status, userMessage: d && d.userMessage, text: d && d.text, message: (d && d.code) || String(status) };
}
async function api(method, url, body, opts) {
  // お店を切り替えている途中は、書き込まない（前のお店の内容が、次のお店に入らないように）
  if (C.switching && method !== "GET" && url !== "/api/salons/switch") throw { code: "cancelled" };
  let res;
  try {
    res = await fetch(url, {
      method, credentials: "same-origin", cache: "no-store",
      headers: Object.assign(body !== undefined ? { "Content-Type": "application/json" } : {}, S.me ? { "X-Salon-Id": S.me.salon.id } : {}),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: opts && opts.signal
    });
  } catch (e) {
    if (e && e.name === "AbortError") throw { code: "cancelled" };
    netTrouble();
    throw errFrom(0, null);
  }
  let d = null;
  try { d = await res.json(); } catch (e) {}
  if (res.status === 401) { banner("ログインが切れました。もう一度ログインしてください。"); setTimeout(goLogin, 1200); }
  if (res.status >= 502) netTrouble();
  if (res.status === 409 && d && d.code === "salon_changed") { C.switching = true; banner(d.userMessage); setTimeout(() => location.reload(), 1500); }
  if (!res.ok) throw errFrom(res.status, d);
  return d;
}

/* データの読み書き（モックの db.doc / collection と同じ使い方にしてあります） */
function markWrite(kind, p) {
  C.pending[kind] = (C.pending[kind] || 0) + 1;
  return p.finally(() => { C.pending[kind]--; C.lastWrite[kind] = Date.now(); });
}
function newDocId() { return "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
function docRef(kind, id) {
  const url = `/api/docs/${kind}/${encodeURIComponent(id)}`;
  return {
    id,
    set: body => markWrite(kind, api("PUT", url, body)),
    delete: () => markWrite(kind, api("DELETE", url)),
    get: async () => {
      try {
        const d = await api("GET", url);
        if (d.data == null) return { exists: false, data: () => undefined };
        return { exists: true, data: () => d.data };
      } catch (e) {
        if (e && e.status === 404) return { exists: false, data: () => undefined };
        throw e;
      }
    }
  };
}
function colRef(kind, query) {
  return {
    doc: id => docRef(kind, id || newDocId()),
    onSnapshot(next, onError) {
      let last = "", stopped = false;
      const load = async () => {
        if (stopped || document.visibilityState === "hidden") return;
        if (C.pending[kind] || Date.now() - (C.lastWrite[kind] || 0) < 2500) return;
        try {
          const d = await api("GET", `/api/docs/${kind}${query || ""}`);
          if (stopped || C.pending[kind] || Date.now() - (C.lastWrite[kind] || 0) < 2500) return;
          const sig = JSON.stringify(d.docs);
          if (sig === last) return;
          last = sig;
          next({ docs: d.docs.map(x => ({ id: x.id, data: () => x.data })), metadata: { fromCache: false } });
        } catch (e) {
          if (!last && onError) onError(e);
        }
      };
      load();
      const t = setInterval(load, 45000);
      const onVis = () => { if (document.visibilityState === "visible") load(); };
      document.addEventListener("visibilitychange", onVis);
      window.addEventListener("online", load);
      const stop = () => { stopped = true; clearInterval(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", load); };
      C.pollers.push(stop);
      return stop;
    }
  };
}

/* Claude API（サーバー経由）。モックの claude.use("sample") と同じ使い方にしてあります */
async function toImagePayload(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = url; });
    const max = 1568, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const x = c.getContext("2d");
    x.fillStyle = "#FFFFFF"; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.85).split(",")[1];
    return { media_type: "image/jpeg", data };
  } catch (e) {
    throw { code: "image_rejected" };
  } finally {
    URL.revokeObjectURL(url);
  }
}
function makeSample() {
  const call = async (prompt, opts = {}, asJson = false) => {
    const images = opts.images ? await Promise.all([].concat(Array.from(opts.images)).slice(0, 2).map(toImagePayload)) : [];
    if (opts.signal && opts.signal.aborted) throw { code: "cancelled" };
    let res;
    try {
      res = await fetch("/api/ai", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, tier: opts.modelTier || "default", json: asJson, images }), signal: opts.signal
      });
    } catch (e) {
      if (!(e && e.name === "AbortError")) netTrouble();
      throw { code: e && e.name === "AbortError" ? "cancelled" : "upstream_error" };
    }
    if (!res.ok) {
      if (res.status >= 502) netTrouble();
      let d = null;
      try { d = await res.json(); } catch (e) {}
      if (res.status === 401) { banner("ログインが切れました。もう一度ログインしてください。"); setTimeout(goLogin, 1200); }
      throw errFrom(res.status, d);
    }
    if (asJson) return (await res.json()).value;
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "", text = "", truncated = false;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const m = JSON.parse(line);
          if (typeof m.d === "string" && m.d) { text += m.d; if (opts.onText) opts.onText({ text, delta: m.d }); }
          else if (m.done) truncated = !!m.truncated;
          else if (m.error) throw { code: m.error, text };
        }
      }
    } catch (e) {
      if (e && e.code) throw e;
      throw { code: opts.signal && opts.signal.aborted ? "cancelled" : "upstream_error", text };
    }
    if (!text.trim()) throw { code: "empty_completion" };
    return { text, truncated };
  };
  const sample = (prompt, opts) => call(prompt, opts, false);
  sample.json = (prompt, opts) => call(prompt, opts, true);
  sample.limits = async () => ({ images: { maxCount: 2, maxInputBytes: 30 * 1024 * 1024, mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"] } });
  return sample;
}

/* 画像の保存。スマホでは共有メニュー（「画像を保存」やInstagramへ）、パソコンではダウンロード */
const downloads = {
  async save({ filename, data }) {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const file = new File([blob], filename, { type: blob.type || "image/png" });
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return { status: "shared" };
      } catch (e) {
        if (e && e.name === "AbortError") throw { code: "declined" };
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return { status: "saved" };
  }
};

/* ========== 起動 ========== */
function setShop(v) { P.shop = v; $("#shop").value = v; }
function renderAll() { renderT0(); renderTplList(); renderTplMain(); renderKarte(); renderStaff(); renderHours(); renderBook(); updateAiUI(); updateModeBar(); scheduleDraw(); }
function updateModeBar() {
  const me = S.me;
  if (!me) return;
  const owner = me.user.role === "owner";
  $("#role-pill").textContent = owner ? "オーナー" : "スタッフ";
  $("#role-pill").className = "pill " + (owner ? "late" : "later");
  $("#user-text").textContent = (me.user.name || me.user.email) + (me.ai.mock ? "（AIはテスト用の文章を返す設定です）" : me.ai.enabled ? "" : "（AIは未設定です）");
  $("#tab-staff").hidden = !owner;
  const pick = $("#salon-pick"), list = me.salons || [];
  pick.hidden = list.length < 2;
  if (list.length >= 2 && pick.options.length !== list.length) {
    pick.textContent = "";
    pick.append(...list.map(x => h("option", { value: x.id }, (x.name || "（店名未設定）") + (x.role === "owner" ? "" : "（スタッフ）"))));
  }
  pick.value = me.salon.id;
}
function startApp() {
  const run = ++C.run;
  S.mode = "db"; S.loading = true;
  S.col = colRef("customer");
  S.settingsRef = docRef("settings", "me");
  TP.t0Ref = docRef("t0", "main");
  S.staffCol = S.role === "admin" ? colRef("staff") : null;
  BK.loadFrom = addDays(todayStr(), -BK_LOOKBACK);
  BK.col = colRef("booking", `?from=${BK.loadFrom}`);
  BK.hoursRef = docRef("hours", "main");
  $("#t0-details").open = true;
  resetForm();
  renderAll();
  C.timer = setTimeout(() => { banner("カルテの読み込みに時間がかかっています。表示が古いかもしれません。"); netTrouble(); }, 10000);
  S.col.onSnapshot(snap => {
    if (run !== C.run) return;
    S.loading = false;
    S.customers = snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));
    if (C.timer) { clearTimeout(C.timer); C.timer = null; banner(""); }
    autoSelect();
    renderKarte();
    const ct = TPLS.find(t => t.id === TP.sel);
    if (ct && ct.fromKarte && S.customers.length && !$("#tpl-cust")) renderTplMain();
  }, () => {
    if (run !== C.run) return;
    if (C.timer) { clearTimeout(C.timer); C.timer = null; }
    S.loading = false;
    banner("カルテを読み込めませんでした。少し時間をおいて開き直してください。");
    renderKarte();
  });
  if (S.staffCol) {
    S.staffCol.onSnapshot(snap => {
      if (run !== C.run) return;
      S.staff = snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));
      staffAutoSelect();
      renderStaff();
    }, () => {});
  } else {
    api("GET", "/api/staff-names").then(d => { S.memberNames = d.names || []; refreshStaffOptions(); renderList(); }).catch(() => {});
  }
  BK.col.onSnapshot(snap => {
    if (run !== C.run) return;
    BK.loaded = true;
    BK.list = snap.docs.map(d => Object.assign({}, d.data(), { id: d.id }));
    renderBook(); renderHome();
  }, () => {
    if (run !== C.run) return;
    BK.loaded = true;
    banner("予約台帳を読み込めませんでした。少し時間をおいて開き直してください。");
    renderBook(); renderHome();
  });
  BK.hoursRef.get().then(s1 => {
    if (run !== C.run) return;
    if (s1.exists) { BK.hours = cleanHours(s1.data()); BK.hoursSaved = true; }
    renderHours(); renderBook(); renderHome();
  }).catch(() => {});
  S.settingsRef.get().then(s => {
    if (run !== C.run || !s.exists) return;
    applySettings(s.data() || {});
    S.lastSet = JSON.stringify(settingsBody());
    renderHome();
  }).catch(() => {});
  TP.t0Ref.get().then(s0 => {
    if (run !== C.run) return;
    if (s0.exists) {
      TP.t0 = Object.assign({}, s0.data() || {});
      const body = {};
      for (const [k] of T0_FIELDS) body[k] = String(TP.t0[k] || "").slice(0, 120);
      TP.t0Last = JSON.stringify(body);
      if (!P.shop && TP.t0.name) setShop(String(TP.t0.name));
    }
    renderT0();
    updatePromptView();
    if (!BK.hoursSaved) { renderHours(); renderBook(); }
    renderHome();
    if (t0Count() >= 7) $("#t0-details").open = false;
  }).catch(() => {});
}

/* ホーム画面への追加の案内 */
function initInstallHint() {
  const bar = $("#install-hint"), text = $("#install-text"), btn = $("#install-btn"), close = $("#install-close");
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  let dismissed = false;
  try { dismissed = localStorage.getItem("salon-install-hint") === "off"; } catch (e) {}
  if (standalone || dismissed) return;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  close.addEventListener("click", () => { bar.hidden = true; try { localStorage.setItem("salon-install-hint", "off"); } catch (e) {} });
  if (ios) {
    text.textContent = "ホーム画面に追加すると、アプリのように使えます。Safariの共有ボタン（□に↑）→「ホーム画面に追加」を押してください。";
    bar.hidden = false;
    return;
  }
  let deferred = null;
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferred = e;
    text.textContent = "このアプリをホーム画面（パソコンはアプリ一覧）に追加できます。";
    btn.hidden = false;
    bar.hidden = false;
  });
  btn.addEventListener("click", async () => {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch (e) {}
    deferred = null;
    bar.hidden = true;
  });
  window.addEventListener("appinstalled", () => { bar.hidden = true; });
}

async function boot() {
  let me;
  try {
    me = await api("GET", "/api/me");
  } catch (e) {
    if (e && e.status === 401) return goLogin();
    banner(e && e.status === 0 ? "サーバーにつながりません。つながってから開き直してください。" : "読み込みに失敗しました。開き直してください。");
    netTrouble();
    setTimeout(boot, 30000);
    return;
  }
  banner("");
  S.me = me;
  S.role = me.user.role === "owner" ? "admin" : "staff";
  S.sample = me.ai.enabled ? makeSample() : null;
  S.downloads = downloads;
  updateModeBar();
  route();
  startApp();
}

initPost();
initKarte();
initTpl();
initStaff();
initAssign();
initBook();
initInstallHint();
$("#salon-pick").addEventListener("change", async e => {
  const id = e.target.value;
  e.target.disabled = true;
  C.switching = true;
  try { await api("POST", "/api/salons/switch", { salonId: id }); location.reload(); }
  catch (err) { C.switching = false; e.target.disabled = false; if (S.me) e.target.value = S.me.salon.id; banner("お店を切り替えられませんでした。もう一度試してください。"); }
});
$("#logout-btn").addEventListener("click", async () => {
  try { await api("POST", "/api/auth/logout", {}); } catch (e) {}
  goLogin();
});
route();
window.addEventListener("hashchange", route);
boot();
}
