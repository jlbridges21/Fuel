import { z } from "zod";
import { handler, HttpError, ok, parseQuery, requireUser } from "@/lib/api";
import { searchUsda } from "@/lib/food-db";

/** Food database search (USDA FoodData Central). No AI involved. */
export const GET = handler(async (req: Request) => {
  await requireUser();
  const { q } = parseQuery(req.url, z.object({ q: z.string().trim().min(2).max(100) }));
  try {
    return ok({ results: await searchUsda(q, { pageSize: 20 }) });
  } catch {
    throw new HttpError(503, "db_unavailable", "The food database is unavailable right now. Try manual entry.");
  }
});
