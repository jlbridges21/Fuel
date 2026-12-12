import Image from "next/image";
import type { ReactNode } from "react";

/** Logo, app name and an optional subtitle in the top-left of Home. */
export function BrandHeader({ subtitle, right }: { subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex h-14 min-w-0 flex-1 items-center gap-2.5">
      <Image src="/icons/mark.svg" alt="" width={30} height={30} priority className="shrink-0" />
      <span className="min-w-0">
        <span className="block text-xl font-extrabold leading-tight tracking-tight">Point &amp; Eat</span>
        {subtitle && <span className="-mt-0.5 block truncate text-xs text-fg-muted">{subtitle}</span>}
      </span>
      <div className="flex-1" />
      {right}
    </div>
  );
}
