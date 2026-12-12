"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AGE_RANGES, GOALS, PLATFORMS, TRACKING_NOW } from "@/lib/early-access";

const HEARD = ["A friend", "Instagram", "TikTok", "Facebook", "Google search", "App Store", "Other"];

const field = "h-12 w-full rounded-2xl border border-[#d6e6fd] bg-white px-4 text-base text-[#0a1b4d] outline-none transition placeholder:text-[#8a97b3] focus:border-[#0066f5] focus:ring-4 focus:ring-[#0066f5]/15";
const lbl = "mb-1.5 block text-sm font-semibold text-[#0a1b4d]";

/** The early-access sign-up on pointandeat.com/download. Posts to /api/early-access. */
export function EarlyAccessForm({ appUrl }: { appUrl: string }) {
  const [form, setForm] = useState({ first_name: "", email: "", age_range: "", goal: "", platform: "", tracking_now: "", heard_from: "", wish: "", marketing_opt_in: true, age_confirmed: false, website: "" });
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const doneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status === "done") doneRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [status]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.first_name.trim()) return setError("Add your first name.");
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError("Enter a valid email address.");
    if (!form.age_range || !form.platform) return setError("Choose your age and phone.");
    if (!form.goal) return setError("Pick your main goal.");
    if (!form.age_confirmed) return setError("Point & Eat is for adults 18 and older. Please confirm your age.");
    setStatus("sending");
    try {
      const res = await fetch("/api/early-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          tracking_now: form.tracking_now || undefined,
          heard_from: form.heard_from || undefined,
          wish: form.wish || undefined,
          source: `${window.location.pathname}${window.location.search}`.slice(0, 200),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
      setStatus("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setStatus("idle");
    }
  };

  if (status === "done")
    return (
      <div ref={doneRef} className="scroll-mt-24 rounded-[28px] border border-[#e2e8f2] bg-white p-8 text-center shadow-[0_30px_60px_-35px_rgb(10_27_77/0.45)]" role="status">
        <div className="brand-gradient mx-auto flex h-14 w-14 items-center justify-center rounded-full text-2xl text-white">✓</div>
        <h2 className="font-display mt-5 text-3xl font-bold">You&apos;re on the list, {form.first_name.split(" ")[0]}!</h2>
        <p className="mt-3 text-[17px] leading-relaxed text-[#4a5878]">We&apos;ll email {form.email} when the iPhone app is ready for you.</p>
        <div className="mt-8 rounded-2xl bg-[#eef4fe] p-5">
          <p className="font-semibold">Don&apos;t want to wait?</p>
          <p className="mt-1 text-[15px] text-[#4a5878]">Start your 50 free scans today in your phone&apos;s browser. No payment needed.</p>
          <a href={`${appUrl}/signup`} className="mt-4 inline-flex h-12 items-center justify-center rounded-2xl bg-[#0066f5] px-6 text-[15px] font-semibold text-white hover:bg-[#0b2c96]">
            Start free now
          </a>
        </div>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-5 rounded-[28px] border border-[#e2e8f2] bg-white p-6 shadow-[0_30px_60px_-35px_rgb(10_27_77/0.45)] sm:p-8" noValidate>
      <div>
        <h2 className="font-display text-2xl font-bold">Request early access</h2>
        <p className="mt-1 text-[15px] text-[#4a5878]">Takes 30 seconds. We use your answers to choose who gets in first.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ea-name" className={lbl}>
            First name
          </label>
          <input id="ea-name" className={field} autoComplete="given-name" required maxLength={60} value={form.first_name} onChange={(e) => set("first_name", e.target.value)} />
        </div>
        <div>
          <label htmlFor="ea-email" className={lbl}>
            Email
          </label>
          <input id="ea-email" className={field} type="email" inputMode="email" autoComplete="email" required maxLength={200} value={form.email} onChange={(e) => set("email", e.target.value)} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ea-age" className={lbl}>
            Age
          </label>
          <select id="ea-age" className={field} required value={form.age_range} onChange={(e) => set("age_range", e.target.value)}>
            <option value="" disabled>
              Choose…
            </option>
            {AGE_RANGES.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ea-platform" className={lbl}>
            Your phone
          </label>
          <select id="ea-platform" className={field} required value={form.platform} onChange={(e) => set("platform", e.target.value)}>
            <option value="" disabled>
              Choose…
            </option>
            {PLATFORMS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className={lbl}>Your main goal</legend>
        <div className="grid grid-cols-2 gap-2">
          {GOALS.map((g) => (
            <label key={g.value} className={`flex cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2.5 text-[15px] transition ${form.goal === g.value ? "border-[#0066f5] bg-[#eef4fe] font-semibold text-[#0b2c96]" : "border-[#d6e6fd] hover:bg-[#f7f9fc]"}`}>
              <input type="radio" name="goal" value={g.value} checked={form.goal === g.value} onChange={() => set("goal", g.value)} className="sr-only" required />
              {g.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ea-tracking" className={lbl}>
            How do you track food now? <span className="font-normal text-[#8a97b3]">(optional)</span>
          </label>
          <select id="ea-tracking" className={field} value={form.tracking_now} onChange={(e) => set("tracking_now", e.target.value)}>
            <option value="">Choose…</option>
            {TRACKING_NOW.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ea-heard" className={lbl}>
            How did you hear about us? <span className="font-normal text-[#8a97b3]">(optional)</span>
          </label>
          <select id="ea-heard" className={field} value={form.heard_from} onChange={(e) => set("heard_from", e.target.value)}>
            <option value="">Choose…</option>
            {HEARD.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="ea-wish" className={lbl}>
          What would make Point &amp; Eat a must-have for you? <span className="font-normal text-[#8a97b3]">(optional)</span>
        </label>
        <textarea id="ea-wish" rows={3} maxLength={500} className={`${field} h-auto py-3`} value={form.wish} onChange={(e) => set("wish", e.target.value)} />
      </div>
      {/* Honeypot: hidden from people, tempting for bots. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set("website", e.target.value)} className="hidden" aria-hidden />
      <div className="space-y-3 text-[15px] text-[#4a5878]">
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#0066f5]" checked={form.age_confirmed} onChange={(e) => set("age_confirmed", e.target.checked)} />
          <span>I&apos;m 18 or older.</span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#0066f5]" checked={form.marketing_opt_in} onChange={(e) => set("marketing_opt_in", e.target.checked)} />
          <span>Email me launch news and tips. Unsubscribe anytime.</span>
        </label>
      </div>
      {error && (
        <p className="rounded-2xl bg-[#fff1ee] px-4 py-3 text-[15px] text-[#b23a1e]" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={status === "sending"} className="inline-flex h-12 w-full items-center justify-center rounded-2xl bg-[#0066f5] px-6 text-[15px] font-semibold text-white shadow-[0_10px_24px_-10px_rgb(0_102_245/0.7)] transition hover:bg-[#0b2c96] disabled:opacity-60">
        {status === "sending" ? "Sending…" : "Request early access"}
      </button>
      <p className="text-center text-[13px] text-[#8a97b3]">
        We only use this to contact you about Point &amp; Eat. See our{" "}
        <Link href="/privacy" className="underline">
          Privacy Policy
        </Link>
        .
      </p>
    </form>
  );
}
