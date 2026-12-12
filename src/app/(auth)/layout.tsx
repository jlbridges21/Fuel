import Image from "next/image";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-safe pb-safe flex min-h-dvh flex-col items-center px-5">
      <div className="flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <div className="mb-8 flex flex-col items-center text-center">
          <Image src="/icons/logo-stacked.svg" alt="Point & Eat" width={180} height={135} priority className="h-auto w-[180px] dark:hidden" />
          <Image src="/icons/logo-stacked-white.svg" alt="Point & Eat" width={180} height={135} priority className="hidden h-auto w-[180px] dark:block" />
          <p className="mt-3 text-sm text-fg-muted">Point. Snap. Eat.</p>
        </div>
        {children}
      </div>
    </div>
  );
}
