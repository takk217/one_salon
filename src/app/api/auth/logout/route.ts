import { cookies } from "next/headers";
import { SESSION_COOKIE, deleteSession } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const POST = handle(async () => {
  const jar = await cookies();
  deleteSession(jar.get(SESSION_COOKIE)?.value);
  const res = json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
});
