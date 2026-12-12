import Image from "next/image";
import { PlateRings } from "@/components/home/brand-header";
import { InstallBanner } from "@/components/home/install-card";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center">
      {/* Brand hero: the "point your phone at the plate" photo under a brand-blue wash, with the white lockup. */}
      <div className="relative h-[34dvh] min-h-[230px] w-full max-w-xl overflow-hidden rounded-b-[36px] sm:mt-4 sm:rounded-[36px]">
        <Image src="/brand/photos/scan-phone.jpg" alt="" fill priority sizes="(max-width: 640px) 100vw, 576px" className="object-cover object-[50%_40%]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgb(10_27_77/0.15)_0%,rgb(11_44_150/0.45)_55%,rgb(10_27_77/0.88)_100%)]" />
        <PlateRings className="absolute -right-14 -top-14 h-52 w-52 text-white/10" />
        <div className="pb-6 absolute inset-x-0 bottom-0 flex flex-col items-center text-center text-white">
          <Image src="/icons/logo-stacked-white.svg" alt="Point & Eat" width={150} height={113} priority className="h-auto w-[150px] drop-shadow-[0_4px_16px_rgb(0_0_0/0.25)]" />
          <p className="mt-2 text-sm font-medium text-white/85">Point. Snap. Eat.</p>
        </div>
      </div>
      <div className="pb-safe flex w-full max-w-sm flex-1 flex-col px-5 py-8">
        <InstallBanner />
        {children}
      </div>
    </div>
  );
}
