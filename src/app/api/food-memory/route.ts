import { z } from "zod";
import { check, handler, ok, parseJson, requireUser } from "@/lib/api";

export const GET = handler(async () => {
  const { supabase } = await requireUser();
  return ok({ items: check(await supabase.from("user_food_preferences").select("*").order("status").order("updated_at", { ascending: false })) });
});

export const POST = handler(async (req: Request) => {
  const { profile, supabase } = await requireUser();
  const body = await parseJson(req, z.object({ category: z.enum(["brand", "beverage", "preparation", "portion", "dietary", "other"]), value: z.string().trim().min(2).max(300) }));
  const item = check(await supabase.from("user_food_preferences").insert({ user_id: profile.id, ...body, status: "active" }).select("*").single());
  return ok({ item });
});
