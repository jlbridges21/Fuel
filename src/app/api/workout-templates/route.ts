import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";
import { templateSchema } from "@/lib/validation";



export const GET = handler(async () => {
  const { supabase } = await requireUser();
  return ok({ templates: check(await supabase.from("workout_templates").select("*").order("created_at", { ascending: false })) });
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const b = await parseJson(req, templateSchema);
  return ok({ template: check(await supabase.from("workout_templates").insert({ ...b, user_id: profile.id }).select("*").single()) });
});
