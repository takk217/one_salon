import { assertSameSalon, requireUser } from "@/lib/auth";
import { listDocs } from "@/lib/docs";
import { handle, json } from "@/lib/http";

type Ctx = { params: Promise<{ kind: string }> };

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  assertSameSalon(req, u);
  const { kind } = await ctx.params;
  return json({ docs: listDocs(u, kind, new URL(req.url).searchParams.get("from")) });
});
