import { requireUser } from "@/lib/auth";
import { aiStatus } from "@/lib/claude";
import { APP_VERSION } from "@/lib/config";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  const u = await requireUser();
  return json({
    user: { id: u.id, email: u.email, role: u.role, isOperator: u.isOperator },
    salon: { id: u.salonId, name: u.salonName },
    ai: aiStatus(),
    version: APP_VERSION
  });
});
