import Image from "next/image";
import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { PlateRings } from "@/components/home/brand-header";
import { PhoneVideo } from "./phone-video";

/**
 * An iPhone mockup for real app screenshots and screen recordings. Every app
 * capture on the site is shown inside one of these, never on its own.
 * Screens are 1179×2556 captures (iPhone 15/16 Pro).
 */
export function Phone({
  src,
  video,
  alt,
  className,
  priority,
  sizes = "(max-width: 640px) 70vw, 320px",
  tilt,
  children,
}: {
  /** A still screen, or the poster frame when `video` is set. */
  src: string;
  /** An mp4 screen recording that plays muted on loop when scrolled into view. */
  video?: string;
  alt: string;
  className?: string;
  priority?: boolean;
  sizes?: string;
  tilt?: "left" | "right";
  children?: ReactNode;
}) {
  return (
    <div
      className={twMerge(
        "relative mx-auto w-full max-w-[300px] select-none",
        tilt === "left" && "lg:-rotate-[4deg]",
        tilt === "right" && "lg:rotate-[4deg]",
        className,
      )}
    >
      {/* Side buttons */}
      <span aria-hidden className="absolute -left-[1.4%] top-[17%] h-[4%] w-[1.6%] rounded-l-sm bg-[#2b2a33]" />
      <span aria-hidden className="absolute -left-[1.4%] top-[24%] h-[7.5%] w-[1.6%] rounded-l-sm bg-[#2b2a33]" />
      <span aria-hidden className="absolute -left-[1.4%] top-[33%] h-[7.5%] w-[1.6%] rounded-l-sm bg-[#2b2a33]" />
      <span aria-hidden className="absolute -right-[1.4%] top-[27%] h-[11%] w-[1.6%] rounded-r-sm bg-[#2b2a33]" />
      {/* Frame: titanium edge, black bezel */}
      <div className="relative rounded-[15.5%/7.2%] bg-[linear-gradient(145deg,#4a4756,#1d1c22_35%,#3a3844_70%,#17161b)] p-[1.6%] shadow-[0_50px_80px_-35px_rgb(10_27_77/0.55),0_20px_40px_-25px_rgb(10_27_77/0.35)]">
        <div className="rounded-[14.5%/6.7%] bg-black p-[3%]">
          <div className="relative aspect-[1179/2556] overflow-hidden rounded-[12%/5.6%] bg-[#f4f7fc]">
            {video ? <PhoneVideo src={video} poster={src} label={alt} /> : <Image src={src} alt={alt} fill priority={priority} sizes={sizes} className="object-cover object-top" />}
            {/* Dynamic Island */}
            <span aria-hidden className="absolute left-1/2 top-[1.5%] z-10 h-[3.4%] w-[31%] -translate-x-1/2 rounded-full bg-black" />
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Two or three phones fanned out, the middle one forward. */
export function PhoneTrio({ phones, className }: { phones: Array<{ src: string; video?: string; alt: string }>; className?: string }) {
  const [a, b, c] = phones;
  return (
    <div className={twMerge("relative mx-auto flex max-w-[760px] items-end justify-center", className)}>
      {a && (
        <div className="relative z-0 hidden w-[30%] translate-x-[12%] translate-y-[6%] -rotate-[6deg] sm:block">
          <Phone {...a} sizes="240px" />
        </div>
      )}
      {b && (
        <div className="relative z-10 w-[62%] sm:w-[36%]">
          <Phone {...b} sizes="(max-width: 640px) 62vw, 280px" />
        </div>
      )}
      {c && (
        <div className="relative z-0 hidden w-[30%] -translate-x-[12%] translate-y-[6%] rotate-[6deg] sm:block">
          <Phone {...c} sizes="240px" />
        </div>
      )}
    </div>
  );
}

/**
 * A 4:3 stage with one or two phones rising from the bottom edge, in place of
 * a photo. Use for feature, step and goal visuals.
 */
export function PhonePanel({
  phones,
  className,
  tone = "light",
  priority,
  badge,
}: {
  phones: Array<{ src: string; video?: string; alt: string }>;
  className?: string;
  tone?: "light" | "brand";
  priority?: boolean;
  badge?: ReactNode;
}) {
  const [a, b] = phones;
  return (
    <div
      className={twMerge(
        "relative aspect-[4/3] overflow-hidden rounded-[32px]",
        tone === "brand" ? "brand-gradient" : "bg-[radial-gradient(120%_90%_at_50%_0%,#ffffff_0%,#eef4fe_45%,#d6e6fd_100%)] ring-1 ring-[#d6e6fd]",
        className,
      )}
    >
      <PlateRings className={twMerge("absolute -right-16 -top-16 h-72 w-72", tone === "brand" ? "text-white/10" : "text-[#0066f5]/[0.07]")} />
      {b ? (
        <>
          <div className="absolute left-[9%] top-[16%] w-[38%]">
            <Phone {...a} priority={priority} sizes="(max-width: 1024px) 38vw, 220px" />
          </div>
          <div className="absolute right-[9%] top-[7%] w-[38%]">
            <Phone {...b} priority={priority} sizes="(max-width: 1024px) 38vw, 220px" />
          </div>
        </>
      ) : (
        <div className="absolute left-1/2 top-[8%] w-[44%] -translate-x-1/2">
          <Phone {...a} priority={priority} sizes="(max-width: 1024px) 44vw, 250px" />
        </div>
      )}
      {badge && <div className="absolute bottom-5 left-5 z-20">{badge}</div>}
    </div>
  );
}

/** A looping, muted lifestyle clip (the phone in it shows the real app). */
export function ScenePlayer({ src, video, alt, className }: { src: string; video: string; alt: string; className?: string }) {
  return (
    <div className={twMerge("relative aspect-video overflow-hidden rounded-[32px] bg-[#0a1b4d] shadow-[0_40px_80px_-35px_rgb(10_27_77/0.55)]", className)}>
      <PhoneVideo src={video} poster={src} label={alt} />
    </div>
  );
}
