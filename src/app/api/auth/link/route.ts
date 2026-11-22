import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, verifyLink } from "@/lib/auth";
import { isHttps, originOf } from "@/lib/http";

export async function GET(req: Request) {
  const origin = originOf(req);
  const t = new URL(req.url).searchParams.get("t") || "";
  try {
    const token = verifyLink(t);
    const res = NextResponse.redirect(`${origin}/`, 303);
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(isHttps(req)));
    return res;
  } catch {
    return NextResponse.redirect(`${origin}/login?e=link`, 303);
  }
}
