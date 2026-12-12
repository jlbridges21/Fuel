import { Card } from "@/components/ui/primitives";

/** Shown when Supabase environment variables are missing. */
export default function SetupPage() {
  return (
    <Card className="space-y-3 p-5 text-sm">
      <h1 className="font-display text-xl font-bold">Almost there</h1>
      <p className="text-fg-muted">Point & Eat isn&apos;t connected to its database yet. Add these environment variables, then restart or redeploy:</p>
      <ul className="list-disc space-y-1 pl-5 font-mono text-xs">
        <li>NEXT_PUBLIC_SUPABASE_URL</li>
        <li>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</li>
        <li>SUPABASE_SECRET_KEY</li>
      </ul>
      <p className="text-fg-muted">The README walks through every step.</p>
    </Card>
  );
}
