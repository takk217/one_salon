import { requireOperator } from "@/lib/auth";
import { runBackup } from "@/lib/backup";
import { handle, json, readJson } from "@/lib/http";

/** バックアップを今すぐ作ります（運営者だけ）。 */
export const POST = handle(async (req: Request) => {
  await requireOperator();
  await readJson(req, 64); // 別のサイトのフォームから押させないため、JSONだけ受け付けます
  return json(await runBackup());
});
