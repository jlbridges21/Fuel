"use client";
import { SITE_URL } from "@/lib/site/config";

export function AgreeCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 text-sm text-fg-muted">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--primary)]" data-testid="signup-agree" />
      <span>
        I&apos;m 18 or older and agree to the{" "}
        <a href={`${SITE_URL}/terms`} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
          Terms
        </a>{" "}
        and{" "}
        <a href={`${SITE_URL}/privacy`} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
          Privacy Policy
        </a>
        .
      </span>
    </label>
  );
}
