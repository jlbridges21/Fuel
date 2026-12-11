import { redirect } from "next/navigation";
import { connection } from "next/server";
import { runEnabledFor } from "@/lib/run/access";

/** Fuel Run screens are unreachable while Fuel Run is switched off (see lib/run/access). */
export default async function RunLayout({ children }: { children: React.ReactNode }) {
  await connection();
  if (!runEnabledFor()) redirect("/");
  return children;
}
