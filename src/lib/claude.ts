import Anthropic from "@anthropic-ai/sdk";
import { getDb } from "./db";
import { HttpError } from "./http";
import type { SessionUser } from "./auth";
import { jstParts, logEvent } from "./events";

/**
 * Claude API の呼び出し。APIキーはサーバーだけが持ち、ブラウザには渡しません。
 * tier: quick（短い文章・要約）／ default（長めの文章・まとめ）
 */

export type Tier = "quick" | "default" | "complex";

const SYSTEM = [
  "あなたは日本のネイルサロンの業務を手伝うアシスタントです。",
  "依頼文に書かれた条件と出力の形に必ず従い、依頼された内容だけを返してください。前置き・あいさつ・説明は書きません。",
  "言語の指定がなければ日本語で書きます。",
  "料金・割引・日付・空き枠・人の名前は、依頼文に書かれたものだけを使い、足したり変えたりしません。",
  "施術の効果は言い切りません。健康・医療・法律について、依頼文にない判断は書きません。"
].join("\n");

export const aiMock = () => process.env.AI_MOCK === "1";
export const aiStatus = () => ({ enabled: aiMock() || !!process.env.ANTHROPIC_API_KEY, mock: aiMock() });

let client: Anthropic | null = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) throw new HttpError(503, "not_configured", "AIが設定されていません（APIキーが未設定です）。");
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
  return client;
}

export function modelFor(tier: Tier) {
  if (tier === "quick") return process.env.CLAUDE_MODEL_QUICK || "claude-haiku-5-5";
  if (tier === "complex") return process.env.CLAUDE_MODEL_COMPLEX || process.env.CLAUDE_MODEL_DEFAULT || "claude-sonnet-5-5";
  return process.env.CLAUDE_MODEL_DEFAULT || "claude-sonnet-5-5";
}

export type ImageIn = { media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string };

export function buildRequest(prompt: string, tier: Tier, images: ImageIn[], asJson: boolean) {
  const content: Anthropic.ContentBlockParam[] = [
    ...images.map(i => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.media_type, data: i.data } })),
    { type: "text" as const, text: prompt }
  ];
  return {
    model: modelFor(tier),
    max_tokens: tier === "quick" ? 2048 : 4096,
    system: asJson ? `${SYSTEM}\n返事はプログラムで読み取ります。JSONだけを返し、ほかの文字は書かないでください。` : SYSTEM,
    messages: [{ role: "user" as const, content }]
  };
}

/** 1人1日あたりの回数を数え、上限を超えたら止めます。 */
export function countUsage(u: SessionUser) {
  const limit = Number(process.env.AI_DAILY_LIMIT || 200);
  const day = jstParts().date; // 日本時間の日付が変わると、また使えます
  const db = getDb();
  const row = db.prepare("SELECT count FROM ai_usage WHERE user_id = ? AND day = ?").get(u.id, day) as { count: number } | undefined;
  if (row && row.count >= limit) throw new HttpError(429, "daily_limit", "今日のAIの利用回数の上限に達しました。明日また使えます。");
  db.prepare(
    "INSERT INTO ai_usage (user_id, day, count) VALUES (?, ?, 1) ON CONFLICT (user_id, day) DO UPDATE SET count = count + 1"
  ).run(u.id, day);
}

export function errorCode(e: unknown): string {
  const err = e as { name?: string; status?: number; message?: string };
  if (err?.name === "APIUserAbortError" || err?.name === "AbortError") return "cancelled";
  if (err?.status === 429) return "rate_limited";
  if (err?.status === 401 || err?.status === 403) return "bad_api_key";
  if (err?.status === 413 || (err?.status === 400 && /too long|too large/i.test(err?.message || ""))) return "prompt_too_large";
  if (err instanceof HttpError) return err.code;
  return "upstream_error";
}

/** AIのエラーを記録します。キーが使えないときは運営者にすぐ知らせます（6時間に1通まで）。 */
export function reportAiError(code: string, e: unknown, u: { id: string; salonId: string }, path = "POST /api/ai") {
  if (code === "cancelled") return;
  console.error("[AI]", e);
  const level = code === "rate_limited" || code === "prompt_too_large" || code === "refused" ? "warn" : "error";
  logEvent({ level, source: "ai", code, message: (e as { message?: string })?.message, userId: u.id, salonId: u.salonId, path });
}

export async function createText(req: ReturnType<typeof buildRequest>, signal?: AbortSignal) {
  const msg = await getClient().messages.create(req, { signal });
  const text = msg.content.map(b => (b.type === "text" ? b.text : "")).join("");
  return { text, stopReason: msg.stop_reason };
}

export function streamText(req: ReturnType<typeof buildRequest>, signal?: AbortSignal) {
  return getClient().messages.stream(req, { signal });
}

/** 決まった形にあてはまらない呼び出し（アプリ内ヘルプ・夜のまとめ）用。 */
export function streamRaw(req: Anthropic.MessageCreateParamsNonStreaming, signal?: AbortSignal) {
  return getClient().messages.stream(req, { signal });
}
export async function createRaw(req: Anthropic.MessageCreateParamsNonStreaming, signal?: AbortSignal) {
  const msg = await getClient().messages.create(req, { signal });
  return { text: msg.content.map(b => (b.type === "text" ? b.text : "")).join(""), stopReason: msg.stop_reason };
}

/** 返事からJSONを取り出します（そのまま／コードブロックの中／最初の { か [ から最後の } か ] まで）。 */
export function parseJsonLoose(text: string): unknown {
  const tries: string[] = [text.trim()];
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) tries.push(fence[1].trim());
  const a = text.search(/[[{]/);
  const b = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (a >= 0 && b > a) tries.push(text.slice(a, b + 1));
  for (const t of tries) {
    try {
      return JSON.parse(t);
    } catch {
      /* 次を試す */
    }
  }
  return undefined;
}

/* ---------- AI_MOCK=1 のときのテスト用の返事 ---------- */
export function mockJson(prompt: string): unknown {
  if (prompt.includes('"likes"')) return { likes: ["くすみ系の色", "短めの長さ"], topics: ["来月、友だちの結婚式"], next: "結婚式に合わせて、上品なデザインを提案する", nailNote: "" };
  if (prompt.includes('"trend"')) return { trend: "落ち着いた色を中心に、季節に合わせて少しずつ変えるのが好み。", topics: ["最近の予定", "前回のデザインの感想"], proposal: "季節に合わせた、くすみ系のデザインを提案する。", greeting: "いつもありがとうございます。そろそろ付け替えの時期ですね。ご都合のよい日があれば教えてください。" };
  if (prompt.includes('"overview"')) return { overview: "（テスト用）記録にそって、良かった点と課題をまとめた例です。", strengths: ["お客様への声かけが丁寧"], growth: ["施術時間の配分"], talk: ["次の目標を一緒に決める"] };
  if (prompt.includes('"label"')) return [
    { label: "お知らせ", head: "年末のご予約はお早めに", body: "12月はご予約が混み合います。ご希望の日がある方は、早めにご相談ください。", motif: "stars" },
    { label: "冬のケア", head: "乾燥の季節の指先ケア", body: "冬は指先が乾燥しやすい季節です。ケアメニューもお気軽にご相談ください。", motif: "dots" },
    { label: "ご相談受付中", head: "成人式のネイル", body: "着物の色に合わせたデザインを、一緒に考えます。", motif: "hearts" }
  ];
  return {};
}
export const mockText = () =>
  "（テスト用の文章です。AI_MOCK=1 のため、Claude APIは呼んでいません）\n\nいつもありがとうございます。今週の空き枠をご案内します。ご希望の日時があれば、LINEまたはDMでお知らせください。\n\n#ネイルサロン #ジェルネイル";
