import { redirect } from "next/navigation";
import { Forbidden } from "@/components/ops/forbidden";
import { OpsShell } from "@/components/ops/shell";
import { getOpsViewer } from "@/lib/ops/auth";

export const dynamic = "force-dynamic";

/** Every console page requires an Owner or Staff account; others see a 403. */
export default async function OpsConsoleLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getOpsViewer();
  if (viewer.status === "signed_out") redirect("/login");
  if (viewer.status === "forbidden") return <Forbidden email={viewer.email} />;
  const { profile, role } = viewer.ctx;
  return (
    <OpsShell role={role} me={{ id: profile.id, email: profile.email, name: profile.display_name }}>
      {children}
    </OpsShell>
  );
}
