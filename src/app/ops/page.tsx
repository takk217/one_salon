import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import OpsClient from "./OpsClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "運営画面｜カルテ帳" };

/** 運営者（OPERATOR_EMAIL）だけの画面。ほかの人には「ない」ページとして見せます。 */
export default async function OpsPage() {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  if (!u.isOperator) notFound();
  return <OpsClient />;
}
