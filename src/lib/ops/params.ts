import "server-only";
import { HttpError, uuid } from "../api";

export type IdRouteContext = { params: Promise<{ id: string }> };

/** Read and validate the [id] route param (a uuid). */
export async function idParam(ctx: IdRouteContext, what = "id"): Promise<string> {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) throw new HttpError(400, "invalid_id", `Invalid ${what}.`);
  return id;
}
