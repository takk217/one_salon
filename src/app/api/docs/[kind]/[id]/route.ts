import { assertSameSalon, requireUser } from "@/lib/auth";
import { deleteDoc, getDoc, putDoc } from "@/lib/docs";
import { handle, json, readJson } from "@/lib/http";

type Ctx = { params: Promise<{ kind: string; id: string }> };

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  assertSameSalon(req, u);
  const { kind, id } = await ctx.params;
  return json(getDoc(u, kind, id));
});

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  assertSameSalon(req, u);
  const { kind, id } = await ctx.params;
  const body = await readJson(req, 300 * 1024);
  return json(putDoc(u, kind, id, body));
});

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  assertSameSalon(req, u);
  const { kind, id } = await ctx.params;
  return json(deleteDoc(u, kind, id));
});
