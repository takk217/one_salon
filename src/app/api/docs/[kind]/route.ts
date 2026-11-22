import { requireUser } from "@/lib/auth";
import { listDocs } from "@/lib/docs";
import { handle, json } from "@/lib/http";

type Ctx = { params: Promise<{ kind: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const u = await requireUser();
  const { kind } = await ctx.params;
  return json({ docs: listDocs(u, kind) });
});
