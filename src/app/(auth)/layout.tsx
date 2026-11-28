import Image from "next/image";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="pt-safe pb-safe flex min-h-dvh flex-col items-center px-5">
      <div className="flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <div className="mb-8 flex flex-col items-center text-center">
          <Image src="/icons/logo-vertical-web.png" alt="Fuel" width={150} height={184} priority className="h-auto w-[120px] dark:hidden" />
          <div className="hidden flex-col items-center dark:flex">
            <Image src="/icons/flame-mark.png" alt="" width={72} height={72} priority />
            <div className="mt-1 text-4xl font-extrabold italic tracking-tight">Fuel</div>
          </div>
          <p className="mt-3 text-sm text-fg-muted">Snap it. Track it. Fuel your goals.</p>
        </div>
        {children}
      </div>
    </div>
  );
}
