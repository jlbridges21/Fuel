"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * A screen recording inside a Phone. Loads only when near the viewport, plays
 * muted on loop while visible, and shows the still poster for people who
 * prefer reduced motion.
 */
export function PhoneVideo({ src, poster, label }: { src: string; poster: string; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [load, setLoad] = useState(false);
  const still = useSyncExternalStore(
    () => () => {},
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setLoad(true);
          v.play().catch(() => {});
        } else v.pause();
      },
      { rootMargin: "200px" },
    );
    io.observe(v);
    return () => io.disconnect();
  }, [still]);

  if (still) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={poster} alt={label} className="absolute inset-0 h-full w-full object-cover" />;
  }
  return (
    <video ref={ref} className="absolute inset-0 h-full w-full object-cover" poster={poster} autoPlay muted loop playsInline preload="none" aria-label={label} src={load ? src : undefined} />
  );
}
