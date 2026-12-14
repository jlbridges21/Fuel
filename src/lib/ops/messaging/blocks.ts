import { z } from "zod";

/**
 * Email template blocks (shared by the editor, the API and the renderer).
 * Pure and client-safe: no server imports here.
 */
const id = z.string().min(1).max(40);
const text = (max: number) => z.string().max(max);

export const blockSchema = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("heading"), text: text(300), level: z.union([z.literal(1), z.literal(2)]).optional() }),
  z.object({ id, type: z.literal("paragraph"), text: text(5000) }),
  z.object({ id, type: z.literal("button"), label: text(80), url: text(1000) }),
  z.object({ id, type: z.literal("image"), src: text(1000), alt: text(300), width: z.number().int().min(40).max(600).optional() }),
  z.object({ id, type: z.literal("divider") }),
  z.object({ id, type: z.literal("spacer"), height: z.number().int().min(4).max(120) }),
]);
export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];
export const blocksSchema = z.array(blockSchema).max(60);

export const templateCategorySchema = z.enum(["marketing", "transactional"]);
export type TemplateCategory = z.infer<typeof templateCategorySchema>;

export const templateInputSchema = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(120),
  category: templateCategorySchema,
  subject: z.string().trim().min(1, "Add a subject line.").max(200),
  preheader: z.string().max(200).nullable().optional(),
  blocks: blocksSchema,
});
export type TemplateInput = z.infer<typeof templateInputSchema>;

/** Merge tags offered in the editor's picker. */
export const MERGE_TAGS: Array<{ tag: string; label: string; example: string }> = [
  { tag: "first_name", label: "First name", example: "Sam" },
  { tag: "scans_used", label: "Scans used", example: "12" },
  { tag: "scans_remaining", label: "Free scans left", example: "38" },
  { tag: "trial_scan_limit", label: "Free scan limit", example: "50" },
  { tag: "days_since_signup", label: "Days since sign-up", example: "4" },
  { tag: "plan", label: "Plan", example: "trial" },
  { tag: "app_url", label: "App link", example: "https://app.pointandeat.com" },
  { tag: "download_url", label: "Download link", example: "https://pointandeat.com/download" },
  { tag: "cancel_survey_url", label: "Cancellation survey link", example: "https://app.pointandeat.com/cancel-survey?t=…" },
];

export const BLOCK_LABELS: Record<BlockType, string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  button: "Button",
  image: "Image",
  divider: "Divider",
  spacer: "Spacer",
};

export function newBlock(type: BlockType, idSeed: string = Math.random().toString(36).slice(2, 10)): Block {
  const bid = `${type.slice(0, 2)}_${idSeed}`;
  switch (type) {
    case "heading":
      return { id: bid, type, text: "A short, friendly headline", level: 1 };
    case "paragraph":
      return { id: bid, type, text: "Hi {{first_name|there}}," };
    case "button":
      return { id: bid, type, label: "Open Point & Eat", url: "{{app_url}}" };
    case "image":
      return { id: bid, type, src: "", alt: "" };
    case "divider":
      return { id: bid, type };
    case "spacer":
      return { id: bid, type, height: 16 };
  }
}
