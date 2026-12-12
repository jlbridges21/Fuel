"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { twMerge } from "tailwind-merge";

/**
 * The real snap-to-log screen recording in an iPhone frame, with the steps it
 * shows listed alongside. The step that's on screen lights up as the video
 * plays, and tapping a step jumps the video there.
 */

const VIDEO = "/brand/app/A-snap-to-log.mp4";
const POSTER = "/brand/app/A-snap-to-log.webp";

// Times are seconds in A-snap-to-log.mp4 (14.3 s long).
const STEPS = [
  { at: 0, title: "Tap the camera", body: "Scan Food is the first option every time you add a meal." },
  { at: 2.6, title: "Point and snap", body: "Frame the plate and take one photo. Add another angle if you like." },
  { at: 5, title: "A few seconds of analysis", body: "Point & Eat picks out each food and estimates its portion." },
  { at: 7.5, title: "Review the estimate", body: "Calories, protein, carbs and fat, plus every ingredient. Fix anything first." },
  { at: 11, title: "Your day updates", body: "Calories left and your macros change as soon as the meal is logged." },
];

export function AppDemo({ tone = "light", className }: { tone?: "light" | "dark"; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [load, setLoad] = useState(false);
  const still = useSyncExternalStore(
    () => () => {},
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
  const [t, setT] = useState(0);
  const dark = tone === "dark";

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

  const active = STEPS.reduce((acc, s, i) => (t >= s.at ? i : acc), 0);

  function seek(i: number) {
    const v = ref.current;
    if (!v) return;
    setLoad(true);
    v.currentTime = STEPS[i].at + 0.05;
    setT(STEPS[i].at + 0.05);
    v.play().catch(() => {});
  }

  return (
    <div className={twMerge("grid items-center gap-10 lg:grid-cols-[minmax(0,360px)_1fr] lg:gap-16", className)}>
      {/* Phone */}
      <div>
      <div className="relative mx-auto w-full max-w-[260px] sm:max-w-[300px]">
        <span aria-hidden className="absolute -left-[1.4%] top-[17%] h-[4%] w-[1.6%] rounded-l-sm bg-[#2b2a33]" />
        <span aria-hidden className="absolute -left-[1.4%] top-[24%] h-[7.5%] w-[1.6%] rounded-l-sm bg-[#2b2a33]" />
        <span aria-hidden className="absolute -left-[1.4%] top-[33%] h-[7.5%] w-[1.6%] rounded-l-sm bg-[#2b2a33]" />
        <span aria-hidden className="absolute -right-[1.4%] top-[27%] h-[11%] w-[1.6%] rounded-r-sm bg-[#2b2a33]" />
        <div className="relative rounded-[15.5%/7.2%] bg-[linear-gradient(145deg,#4a4756,#1d1c22_35%,#3a3844_70%,#17161b)] p-[1.6%] shadow-[0_50px_80px_-35px_rgb(10_27_77/0.55),0_20px_40px_-25px_rgb(10_27_77/0.35)]">
          <div className="rounded-[14.5%/6.7%] bg-black p-[3%]">
            <div className="relative aspect-[1179/2556] overflow-hidden rounded-[12%/5.6%] bg-[#f4f7fc]">
              {still ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={POSTER} alt="The Point & Eat home screen" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <video
                  ref={ref}
                  className="absolute inset-0 h-full w-full object-cover"
                  poster={POSTER}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="none"
                  aria-label="Screen recording: scanning a burrito bowl in Point & Eat, reviewing the estimate and logging it"
                  src={load ? VIDEO : undefined}
                  onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                />
              )}
              <span aria-hidden className="absolute left-1/2 top-[1.5%] z-10 h-[3.4%] w-[31%] -translate-x-1/2 rounded-full bg-black" />
            </div>
          </div>
        </div>
      </div>

      {/* Phones: the current step, right under the video */}
      {!still && (
        <div className="mx-auto mt-6 max-w-[340px] text-center lg:hidden" aria-live="polite">
          <div className="flex justify-center gap-1.5">
            {STEPS.map((s, i) => (
              <button
                key={s.title}
                type="button"
                aria-label={`Step ${i + 1}: ${s.title}`}
                onClick={() => seek(i)}
                className={twMerge("h-1.5 rounded-full transition-all", i === active ? "w-8 bg-[#0066f5]" : dark ? "w-4 bg-white/25" : "w-4 bg-[#c9d8ef]")}
              />
            ))}
          </div>
          <p className={twMerge("mt-4 text-[17px] font-bold", dark ? "text-white" : "text-[#0a1b4d]")}>
            {active + 1}. {STEPS[active].title}
          </p>
          <p className={twMerge("mt-1 text-[15px] leading-relaxed", dark ? "text-white/70" : "text-[#4a5878]")}>{STEPS[active].body}</p>
        </div>
      )}
      </div>

      {/* Steps */}
      <ol className={twMerge("space-y-2", !still && "hidden lg:block")}>
        {STEPS.map((s, i) => {
          const on = !still && i === active;
          const end = STEPS[i + 1]?.at ?? 14.3;
          const pct = on ? Math.min(100, Math.max(0, ((t - s.at) / (end - s.at)) * 100)) : 0;
          return (
            <li key={s.title}>
              <button
                type="button"
                onClick={() => seek(i)}
                className={twMerge(
                  "relative w-full overflow-hidden rounded-2xl px-5 py-4 text-left transition",
                  dark ? (on ? "bg-white/10" : "hover:bg-white/5") : on ? "bg-white shadow-[0_20px_40px_-30px_rgb(10_27_77/0.45)] ring-1 ring-[#d6e6fd]" : "hover:bg-white/70",
                )}
              >
                <span className="flex items-start gap-4">
                  <span
                    className={twMerge(
                      "font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition",
                      on ? "brand-gradient text-white" : dark ? "bg-white/10 text-white/70" : "bg-[#eef4fe] text-[#0066f5]",
                    )}
                  >
                    {i + 1}
                  </span>
                  <span>
                    <span className={twMerge("block text-[17px] font-bold", dark ? "text-white" : "text-[#0a1b4d]", !on && !still && "opacity-70")}>{s.title}</span>
                    <span className={twMerge("mt-1 block text-[15px] leading-relaxed", dark ? "text-white/70" : "text-[#4a5878]", !on && !still && "opacity-80")}>{s.body}</span>
                  </span>
                </span>
                {on && <span aria-hidden className="absolute bottom-0 left-0 h-[3px] bg-[#0066f5]" style={{ width: `${pct}%` }} />}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
