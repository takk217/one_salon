import { requireOperator } from "@/lib/auth";
import { runDigest } from "@/lib/digest";
import { handle, json, readJson } from "@/lib/http";

/** 夜のまとめを今すぐ作ります。{ send: false } なら見るだけ（送らず、送った印も付けません）。 */
export const POST = handle(async (req: Request) => {
  await requireOperator();
  const b = await readJson(req, 1024);
  const r = await runDigest({ send: b.send === true });
  return json(r);
});
