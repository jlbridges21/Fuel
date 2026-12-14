import { z } from "zod";
import { handler, ok, parseJson } from "@/lib/api";
import { requireStaff } from "@/lib/ops/auth";
import { blocksSchema, templateCategorySchema } from "@/lib/ops/messaging/blocks";
import { renderPreview } from "@/lib/ops/messaging/preview";

export const dynamic = "force-dynamic";

const schema = z.object({
  subject: z.string().max(200).default(""),
  preheader: z.string().max(200).nullable().optional(),
  category: templateCategorySchema.default("marketing"),
  blocks: blocksSchema,
  user_id: z.string().uuid().nullable().optional(),
});

/** Render unsaved editor content (read-only; nothing is stored or sent). */
export const POST = handler(async (req: Request) => {
  await requireStaff();
  const body = await parseJson(req, schema);
  const r = await renderPreview({ subject: body.subject || "(no subject)", preheader: body.preheader, category: body.category, blocks: body.blocks }, body.user_id ?? null);
  return ok({ subject: r.subject, preheader: r.preheader, html: r.html, text: r.text, sample: r.sample, userFound: r.userFound });
});
