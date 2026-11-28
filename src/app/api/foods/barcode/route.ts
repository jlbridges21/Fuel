import { z } from "zod";
import { handler, HttpError, ok, parseQuery, requireUser } from "@/lib/api";
import { lookupBarcode } from "@/lib/food-db";

/** Barcode lookup via Open Food Facts. */
export const GET = handler(async (req: Request) => {
  await requireUser();
  const { code } = parseQuery(req.url, z.object({ code: z.string().regex(/^\d{6,14}$/, "Enter a valid barcode") }));
  try {
    const product = await lookupBarcode(code);
    return ok({ product });
  } catch {
    throw new HttpError(503, "db_unavailable", "The product database is unavailable right now.");
  }
});
