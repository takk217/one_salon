import { requireUser } from "@/lib/auth";
import { staffNames } from "@/lib/docs";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  const u = await requireUser();
  return json({ names: staffNames(u) });
});
