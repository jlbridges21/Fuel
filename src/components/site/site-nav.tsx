"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { twMerge } from "tailwind-merge";
import { Phone } from "./phone";
import type { NavItem } from "@/lib/site/config";

/*
 * The marketing site's header navigation. Dropdowns open on hover or click and
 * close when a link is chosen, on Escape, on a click elsewhere, and whenever
 * the page changes.
 */

const SCREENS = {
  home: { src: "/brand/app/03-home-top.webp", alt: "Point & Eat home screen" },
  result: { src: "/brand/app/08-photo-result.webp", alt: "A meal logged in Point & Eat with estimated calories and macros" },
  plan: { src: "/brand/app/02-onboarding-6-plan.webp", alt: "A daily plan with calorie and macro targets in Point & Eat" },
};

/** The current path, read after mount: the proxy rewrites URLs, so the server can't know it. */
const noSubscribe = () => () => {};
function useClientPath() {
  const pathname = usePathname(); // re-renders on every navigation
  const path = useSyncExternalStore(noSubscribe, () => window.location.pathname, () => "");
  return { path, pathname };
}

/** Runs `reset` during render when the page changes (no effect needed). */
function useOnNavigate(pathname: string, reset: () => void) {
  const [last, setLast] = useState(pathname);
  if (last !== pathname) {
    setLast(pathname);
    reset();
  }
}

const isActive = (path: string, n: NavItem) =>
  !!path && (path === n.href || path.startsWith(`${n.href}/`) || !!n.groups?.some((g) => g.links.some((l) => path === l.href || path.startsWith(`${l.href}/`))));

export function DesktopNav({ items }: { items: NavItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const { path, pathname } = useClientPath();
  const root = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useOnNavigate(pathname, () => setOpen(null));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(null);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const enter = (label: string) => {
    clearTimeout(timer.current);
    setOpen(label);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(null), 120);
  };
  const close = () => {
    clearTimeout(timer.current);
    setOpen(null);
  };

  const top = "flex items-center gap-1 rounded-xl px-3 py-2 text-[15px] font-medium transition";
  return (
    <nav ref={root} className="hidden flex-1 items-center gap-0.5 lg:flex" aria-label="Main">
      {items.map((n) => {
        const active = isActive(path, n);
        if (!n.groups) {
          return (
            <Link key={n.href} href={n.href} onClick={close} aria-current={path === n.href ? "page" : undefined} className={twMerge(top, active ? "text-[#0a1b4d]" : "text-[#4a5878] hover:bg-[#eef4fe] hover:text-[#0a1b4d]")}>
              {n.label}
            </Link>
          );
        }
        const isOpen = open === n.label;
        return (
          <div key={n.href} className="relative" onMouseEnter={() => enter(n.label)} onMouseLeave={leave}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={`menu-${n.href.slice(1)}`}
              onClick={() => (isOpen ? close() : enter(n.label))}
              className={twMerge(top, isOpen ? "bg-[#eef4fe] text-[#0a1b4d]" : active ? "text-[#0a1b4d]" : "text-[#4a5878] hover:bg-[#eef4fe] hover:text-[#0a1b4d]")}
            >
              {n.label}
              <svg viewBox="0 0 20 20" className={twMerge("h-4 w-4 transition", isOpen && "rotate-180")} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div id={`menu-${n.href.slice(1)}`} hidden={!isOpen} className="absolute left-0 top-full z-50 pt-2">
              <div className="flex gap-2 rounded-3xl border border-[#e2e8f2] bg-white p-2 shadow-2xl shadow-[#0a1b4d]/15">
                <div className="flex flex-col">
                  <div className="flex gap-2">
                    {n.groups.map((g) => (
                      <div key={g.title} className="w-[264px]">
                        <p className="px-4 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-[#8592ad]">{g.title}</p>
                        {g.links.map((l) => (
                          <Link key={l.href} href={l.href} onClick={close} aria-current={path === l.href ? "page" : undefined} className={twMerge("block rounded-2xl px-4 hover:bg-[#eef4fe]", l.detail ? "py-2.5" : "py-2", path === l.href && "bg-[#eef4fe]")}>
                            <span className="block text-[15px] font-semibold text-[#0a1b4d]">{l.label}</span>
                            {l.detail && <span className="mt-0.5 block text-[13px] text-[#4a5878]">{l.detail}</span>}
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                  {n.all && (
                    <Link href={n.all.href} onClick={close} className="mx-2 mb-1 mt-2 flex items-center gap-1 border-t border-[#e2e8f2] px-2 pt-3 text-[14px] font-semibold text-[#0066f5] hover:text-[#0b2c96]">
                      {n.all.label}
                      <span aria-hidden>→</span>
                    </Link>
                  )}
                </div>
                {n.promo && (
                  <Link href={n.promo.href} onClick={close} className="group/promo relative flex w-[230px] flex-col overflow-hidden rounded-[20px] bg-[radial-gradient(120%_90%_at_50%_0%,#ffffff_0%,#eef4fe_45%,#d6e6fd_100%)] p-5 ring-1 ring-[#d6e6fd]">
                    <span className="text-[15px] font-bold text-[#0a1b4d]">{n.promo.title}</span>
                    <span className="mt-1 text-[13px] leading-snug text-[#4a5878]">{n.promo.body}</span>
                    <span className="mt-2 text-[13px] font-semibold text-[#0066f5] group-hover/promo:text-[#0b2c96]">How it works →</span>
                    <div className="relative -mb-24 mt-4 w-[64%] self-center transition group-hover/promo:-translate-y-1">
                      <Phone {...SCREENS[n.promo.screen]} sizes="150px" />
                    </div>
                  </Link>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

export function MobileNav({ items, signInHref, cta }: { items: NavItem[]; signInHref: string; cta: { href: string; label: string } }) {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<string | null>(null);
  const { path, pathname } = useClientPath();
  const root = useRef<HTMLDivElement>(null);
  useOnNavigate(pathname, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  const close = () => setOpen(false);

  return (
    <div ref={root} className="ml-auto lg:hidden">
      <button type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)} className="flex h-10 w-10 items-center justify-center rounded-xl text-[#0a1b4d] hover:bg-[#eef4fe]">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
          <div id="mobile-menu" className="absolute inset-x-3 top-[calc(100%+6px)] z-40 max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-3xl border border-[#e2e8f2] bg-white p-2 shadow-2xl shadow-[#0a1b4d]/15">
            {items.map((n) =>
              n.groups ? (
                <div key={n.href} className="border-b border-[#e2e8f2] last:border-0">
                  <button type="button" aria-expanded={section === n.label} onClick={() => setSection(section === n.label ? null : n.label)} className="flex w-full items-center justify-between rounded-2xl px-4 py-3.5 text-[16px] font-semibold text-[#0a1b4d]">
                    {n.label}
                    <svg viewBox="0 0 20 20" className={twMerge("h-5 w-5 text-[#8592ad] transition", section === n.label && "rotate-180")} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                      <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  {section === n.label && (
                    <div className="pb-2">
                      {n.groups.map((g) => (
                        <div key={g.title}>
                          <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8592ad]">{g.title}</p>
                          {g.links.map((l) => (
                            <Link key={l.href} href={l.href} onClick={close} className={twMerge("block rounded-2xl px-4 py-2.5 text-[15px] font-medium text-[#0a1b4d] hover:bg-[#eef4fe]", path === l.href && "bg-[#eef4fe]")}>
                              {l.label}
                            </Link>
                          ))}
                        </div>
                      ))}
                      {n.all && (
                        <Link href={n.all.href} onClick={close} className="block px-4 py-2.5 text-[15px] font-semibold text-[#0066f5]">
                          {n.all.label} →
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <Link key={n.href} href={n.href} onClick={close} className={twMerge("block border-b border-[#e2e8f2] px-4 py-3.5 text-[16px] font-semibold text-[#0a1b4d] last:border-0", path === n.href && "text-[#0066f5]")}>
                  {n.label}
                </Link>
              ),
            )}
            <div className="mt-2 grid grid-cols-2 gap-2 p-1">
              <a href={signInHref} className="flex h-12 items-center justify-center rounded-2xl text-[15px] font-semibold text-[#0a1b4d] ring-1 ring-[#d6e6fd]">
                Sign in
              </a>
              <Link href={cta.href} onClick={close} className="flex h-12 items-center justify-center rounded-2xl bg-[#0066f5] text-[15px] font-semibold text-white">
                {cta.label}
              </Link>
            </div>
          </div>
      )}
    </div>
  );
}

/**
 * A slim call-to-action bar pinned to the bottom of small screens once the
 * reader scrolls past the first screen. Hidden on the page it links to.
 */
export function MobileCtaBar({ cta, note }: { cta: { href: string; label: string }; note: string }) {
  const { path } = useClientPath();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 0.9);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (path === cta.href) return null;
  return (
    <div
      aria-hidden={!shown}
      className={twMerge(
        "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex items-center gap-3 rounded-2xl border border-[#e2e8f2] bg-white/95 p-2 pl-4 shadow-2xl shadow-[#0a1b4d]/20 backdrop-blur transition duration-300 lg:hidden",
        shown ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-[150%] opacity-0",
      )}
    >
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-[#4a5878]">{note}</p>
      <Link href={cta.href} tabIndex={shown ? 0 : -1} className="flex h-11 shrink-0 items-center rounded-xl bg-[#0066f5] px-4 text-[14px] font-semibold text-white">
        {cta.label}
      </Link>
    </div>
  );
}
