import { requireUser } from "@/lib/auth";
import {
  aiMock, aiStatus, buildRequest, reportAiError, countUsage, createText, errorCode, mockJson, mockText, parseJsonLoose, streamText,
  type ImageIn, type Tier
} from "@/lib/claude";
import { handle, HttpError, json, readJson } from "@/lib/http";
import { ndjson } from "@/lib/stream";

/**
 * POST /api/ai
 *   { prompt, tier: "quick"|"default", json: boolean, images?: [{ media_type, data(base64) }] }
 * json:true  → { value } を返す（JSONに読めなければ 502 invalid_json）
 * json:false → 1行1つのJSONで流す: {"d":"追加の文字"} … {"done":true,"truncated":false} ／ {"error":"code"}
 */
const MEDIA = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_PROMPT = 100_000;
const MAX_IMAGE_B64 = 7 * 1024 * 1024;

export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  const body = await readJson(req, 16 * 1024 * 1024);
  const prompt = String(body.prompt ?? "");
  if (!prompt.trim()) throw new HttpError(400, "bad_request");
  if (prompt.length > MAX_PROMPT) throw new HttpError(413, "prompt_too_large", "入力が長すぎます。短くしてください。");
  const tier: Tier = body.tier === "quick" || body.tier === "complex" ? body.tier : "default";
  const asJson = body.json === true;
  const images: ImageIn[] = (Array.isArray(body.images) ? body.images : []).slice(0, 2).map(raw => {
    const i = raw as { media_type?: string; data?: string };
    if (!i || !MEDIA.has(String(i.media_type)) || typeof i.data !== "string" || i.data.length > MAX_IMAGE_B64) {
      throw new HttpError(400, "image_rejected", "この写真は使えません。JPEGかPNGの写真にしてください。");
    }
    return { media_type: i.media_type as ImageIn["media_type"], data: i.data };
  });
  if (!aiStatus().enabled) throw new HttpError(503, "not_configured", "AIが設定されていません（APIキーが未設定です）。");
  countUsage(u);

  if (aiMock()) {
    if (asJson) return json({ value: mockJson(prompt) });
    return ndjson(async send => {
      for (const part of mockText().match(/[\s\S]{1,12}/g) || []) {
        send({ d: part });
        await new Promise(r => setTimeout(r, 25));
      }
      send({ done: true, truncated: false });
    });
  }

  const request = buildRequest(prompt, tier, images, asJson);

  if (asJson) {
    try {
      const { text, stopReason } = await createText(request, req.signal);
      if (stopReason === "refusal") return json({ code: "refused" }, { status: 422 });
      const value = parseJsonLoose(text);
      if (value === undefined || stopReason === "max_tokens") return json({ code: "invalid_json", text }, { status: 502 });
      return json({ value });
    } catch (e) {
      const code = errorCode(e);
      reportAiError(code, e, u);
      return json({ code }, { status: code === "rate_limited" ? 429 : code === "not_configured" ? 503 : 502 });
    }
  }

  return ndjson(async (send, signal) => {
    const stream = streamText(request, signal);
    stream.on("text", d => send({ d }));
    try {
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") send({ error: "refused" });
      else send({ done: true, truncated: final.stop_reason === "max_tokens" });
    } catch (e) {
      const code = errorCode(e);
      reportAiError(code, e, u);
      send({ error: code });
    }
  }, req.signal);
});
