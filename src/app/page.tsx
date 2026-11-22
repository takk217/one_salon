import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { MARKUP } from "@/client/markup";
import Boot from "@/components/Boot";
import HelpWidget from "@/components/HelpWidget";
import { aiStatus } from "@/lib/claude";
import { APP_VERSION } from "@/lib/config";

export const dynamic = "force-dynamic";

/** アプリ本体。画面は静的なHTMLで、動きは src/client/app.js が付けます。 */
export default async function Home() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return (
    <>
      <div id="app-root" dangerouslySetInnerHTML={{ __html: MARKUP }} />
      <Boot />
      <HelpWidget email={user.email} aiEnabled={aiStatus().enabled} version={APP_VERSION} />
    </>
  );
}
