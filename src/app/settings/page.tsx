import { redirect } from "next/navigation";
import { getSessionUser, mySalons } from "@/lib/auth";
import SettingsClient from "./SettingsClient";
import HelpWidget from "@/components/HelpWidget";
import { aiStatus } from "@/lib/claude";
import { APP_VERSION } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const u = await getSessionUser();
  if (!u) redirect("/login");
  return (
    <>
      <SettingsClient email={u.email} name={u.name} role={u.role} salonId={u.salonId} salonName={u.salonName} salons={mySalons(u.id)} isOperator={u.isOperator} />
      <HelpWidget email={u.email} aiEnabled={aiStatus().enabled} version={APP_VERSION} />
    </>
  );
}
