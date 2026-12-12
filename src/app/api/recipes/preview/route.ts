import { z } from "zod";
import { handler, HttpError, ok, parseJson, requireUser } from "@/lib/api";
import { fetchPublicText } from "@/lib/net/safe-fetch";
import { parseRecipeHtml } from "@/lib/nutrition/recipe";

const schema = z.object({ url: z.string().trim().min(8).max(2000) });

/**
 * Read a recipe from a link — no AI. Uses the schema.org Recipe data most
 * recipe sites publish (title, servings, ingredients, per-serving nutrition).
 */
export const POST = handler(async (req: Request) => {
  await requireUser();
  const { url } = await parseJson(req, schema);
  const { text, finalUrl } = await fetchPublicText(url, {
    accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
    maxBytes: 4_000_000,
    timeoutMs: 12_000,
    messages: {
      badUrl: "That doesn't look like a link. Copy the recipe page's address and paste it here.",
      unreachable: "Point & Eat couldn't open that page. Check the link and try again.",
      gone: "That page no longer exists.",
    },
  });
  const recipe = parseRecipeHtml(text, finalUrl);
  if (!recipe) throw new HttpError(422, "no_recipe", "Point & Eat couldn't find a recipe on that page. Try the recipe's own page (not a video or a social post), or log it another way.");
  return ok({ recipe: { ...recipe, sourceUrl: finalUrl } });
});
