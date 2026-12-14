import { check, handler, ok, parseJson } from "@/lib/api";
import { opsEnv, opsIntegrations } from "@/lib/env";
import { audit } from "@/lib/ops/audit";
import { requireOwner } from "@/lib/ops/auth";
import { broadcastInputSchema } from "@/lib/ops/messaging/broadcasts";
import { createAdminClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Broadcast list + the options the composer needs (Owner). */
export const GET = handler(async () => {
  await requireOwner();
  const admin = createAdminClient();
  const [list, segments, templates] = await Promise.all([
    admin.from("broadcasts").select("*").order("created_at", { ascending: false }).limit(200),
    admin.from("saved_segments").select("id, name, description").order("name").limit(500),
    admin.from("email_templates").select("id, name, category, subject").eq("archived", false).order("name").limit(500),
  ]);
  return ok({
    broadcasts: check(list) ?? [],
    segments: segments.data ?? [],
    templates: templates.data ?? [],
    config: { email: opsIntegrations.email, push: opsIntegrations.push, postalAddress: Boolean(opsEnv.companyPostalAddress) },
  });
});

export const POST = handler(async (req: Request) => {
  const ctx = await requireOwner();
  const body = await parseJson(req, broadcastInputSchema);
  const row = check(
    await createAdminClient()
      .from("broadcasts")
      .insert({
        name: body.name,
        channel: body.channel,
        segment_id: body.segment_id ?? null,
        template_id: body.channel === "email" ? (body.template_id ?? null) : null,
        push: body.channel === "push" ? (body.push ?? null) : null,
        category: body.category,
        apply_caps: body.apply_caps,
        status: "draft",
        created_by: ctx.profile.id,
      })
      .select("*")
      .single(),
  );
  await audit(ctx, { action: "broadcast.create", targetType: "broadcast", targetId: row.id, after: body }, req);
  return ok({ broadcast: row }, { status: 201 });
});
