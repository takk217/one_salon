import { requireUser } from "@/lib/auth";
import { aiMock, aiStatus, countUsage, errorCode, modelFor, reportAiError, streamRaw } from "@/lib/claude";
import { helpGuide, helpInstructions } from "@/lib/help-guide";
import { FAQ } from "@/lib/help-faq";
import { REPLY_BY } from "@/lib/support-policy";
import { handle, HttpError, readJson } from "@/lib/http";
import { ndjson } from "@/lib/stream";

/**
 * POST /api/help  アプリ内の「？」→「質問する」
 *   { question, history?: [{ role: "user"|"assistant", text }], page? }
 * 返事は /api/ai と同じ形で流します: {"d":"…"} … {"done":true}／{"error":"code"}
 * 質問と答えはサーバーに残しません（問い合わせに付けて送ったときだけ残ります）。
 */
type Turn = { role: "user" | "assistant"; text: string };
const MAX_Q = 800;
const MAX_TURN = 3000;
const MAX_HISTORY = 8;

export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  const body = await readJson(req, 64 * 1024);
  const question = String(body.question ?? "").trim();
  if (!question) throw new HttpError(400, "bad_request", "質問を入れてください。");
  if (question.length > MAX_Q) throw new HttpError(413, "prompt_too_large", `質問は${MAX_Q}文字までにしてください。`);
  const page = String(body.page ?? "").slice(0, 40);
  const history = cleanHistory(body.history);
  if (!aiStatus().enabled) throw new HttpError(503, "not_configured", "AIの案内は、いま使えません。下のよくある質問か、問い合わせをご利用ください。");
  countUsage(u);

  if (aiMock()) {
    return ndjson(async send => {
      for (const part of mockAnswer(question).match(/[\s\S]{1,10}/g) || []) {
        send({ d: part });
        await new Promise(r => setTimeout(r, 20));
      }
      send({ done: true, truncated: false });
    });
  }

  const messages = [...history, { role: "user" as const, text: question }].map(t => ({ role: t.role, content: t.text }));
  return ndjson(async (send, signal) => {
    const stream = streamRaw(
      {
        model: modelFor("quick"),
        max_tokens: 900,
        // ガイドの部分は毎回同じなので、キャッシュして安く・速くします
        system: [
          { type: "text", text: `# 使い方ガイド\n${helpGuide()}`, cache_control: { type: "ephemeral" } },
          { type: "text", text: helpInstructions({ role: u.role, page }) }
        ],
        messages
      },
      signal
    );
    stream.on("text", d => send({ d }));
    try {
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") send({ error: "refused" });
      else send({ done: true, truncated: final.stop_reason === "max_tokens" });
    } catch (e) {
      const code = errorCode(e);
      reportAiError(code, e, u, "POST /api/help");
      send({ error: code });
    }
  }, req.signal);
});

function cleanHistory(raw: unknown): Turn[] {
  if (!Array.isArray(raw)) return [];
  const out: Turn[] = [];
  for (const r of raw.slice(-MAX_HISTORY)) {
    const t = r as { role?: string; text?: string };
    if ((t?.role !== "user" && t?.role !== "assistant") || typeof t.text !== "string" || !t.text.trim()) continue;
    const role = t.role as Turn["role"];
    if (out.length && out[out.length - 1].role === role) continue;
    out.push({ role, text: t.text.slice(0, MAX_TURN) });
  }
  while (out.length && out[0].role !== "user") out.shift();
  if (out.length && out[out.length - 1].role === "user") out.pop();
  return out;
}

function mockAnswer(q: string) {
  const hit = FAQ.find(f => f.q.split(/[・、 ]/).some(w => w.length >= 2 && q.includes(w.replace(/[「」？]/g, ""))));
  const a = hit ? hit.a : `（テスト用の答えです。AI_MOCK=1 のため、Claude APIは呼んでいません）\n解決しないときは、この画面の「問い合わせ」から送ってください。返事は${REPLY_BY}です。`;
  return a;
}
