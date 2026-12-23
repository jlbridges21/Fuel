import { handler, ok } from "@/lib/api";
import { requireUserOrDevice } from "@/lib/device";
import { todayNumbers } from "@/lib/today";

/** For the iPhone's widgets and Siri. */
export const GET = handler(async () => {
  const { profile, supabase } = await requireUserOrDevice();
  return ok({ today: await todayNumbers(supabase, profile) });
});
