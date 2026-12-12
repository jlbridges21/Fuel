import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import { PlateRings } from "@/components/home/brand-header";
import { APP_URL, COMPANY, DISCLAIMER_SHORT, FOOTER, LAUNCH, NAV } from "@/lib/site/config";

/* Marketing site building blocks. Server components only, light theme only. */

const join = (...c: Array<string | false | null | undefined>) => twMerge(c.filter(Boolean).join(" "));

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={join("mx-auto w-full max-w-6xl px-5 sm:px-8", className)}>{children}</div>;
}

export function Eyebrow({ children, light }: { children: ReactNode; light?: boolean }) {
  return <p className={join("text-[13px] font-semibold uppercase tracking-[0.14em]", light ? "text-white/75" : "text-[#0066f5]")}>{children}</p>;
}

export function H1({ children, className }: { children: ReactNode; className?: string }) {
  return <h1 className={join("font-display text-[40px] font-extrabold leading-[1.05] sm:text-6xl", className)}>{children}</h1>;
}

export function H2({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={join("font-display text-[32px] font-bold leading-[1.1] sm:text-[44px]", className)}>{children}</h2>;
}

export function Lead({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={join("text-lg leading-relaxed text-[#4a5878] sm:text-xl", className)}>{children}</p>;
}

type BtnProps = { href: string; children: ReactNode; variant?: "primary" | "secondary" | "white" | "ghost-white"; className?: string };
export function Btn({ href, children, variant = "primary", className }: BtnProps) {
  const styles = {
    primary: "bg-[#0066f5] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_10px_24px_-10px_rgb(0_102_245/0.7)] hover:bg-[#0b2c96]",
    secondary: "bg-white text-[#0a1b4d] ring-1 ring-[#d6e6fd] hover:bg-[#eef4fe]",
    white: "bg-white text-[#0b2c96] shadow-lg shadow-black/10 hover:bg-[#eef4fe]",
    "ghost-white": "text-white ring-1 ring-white/40 hover:bg-white/10",
  }[variant];
  const external = href.startsWith("http") || href.startsWith("mailto:");
  const cls = join("inline-flex h-12 items-center justify-center gap-2 rounded-2xl px-6 text-[15px] font-semibold transition active:scale-[0.98]", styles, className);
  return external ? (
    <a href={href} className={cls}>
      {children}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

/** The main call to action, which follows the launch status. */
export function GetAppButtons({ light, className }: { light?: boolean; className?: string }) {
  if (LAUNCH.status === "live" && LAUNCH.appStoreUrl) {
    return (
      <div className={join("flex flex-wrap gap-3", className)}>
        <Btn href={LAUNCH.appStoreUrl} variant={light ? "white" : "primary"}>
          <AppleGlyph /> Download on the App Store
        </Btn>
        <Btn href="/pricing" variant={light ? "ghost-white" : "secondary"}>
          See pricing
        </Btn>
      </div>
    );
  }
  return (
    <div className={join("flex flex-wrap items-center gap-3", className)}>
      <Btn href="/download" variant={light ? "white" : "primary"}>
        Get early access
      </Btn>
      <Btn href="/how-it-works" variant={light ? "ghost-white" : "secondary"}>
        See how it works
      </Btn>
    </div>
  );
}

function AppleGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
      <path d="M16.4 12.7c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8 2.3-1.3 3.1-2.5c1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM13.9 5.1c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z" />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#e2e8f2]/70 bg-white/85 backdrop-blur-xl">
      <Container className="flex h-16 items-center gap-6">
        <Link href="/" aria-label="Point & Eat home" className="shrink-0">
          <Image src="/icons/logo-horizontal.svg" alt="Point & Eat" width={152} height={36} priority className="h-8 w-auto" />
        </Link>
        <nav className="hidden flex-1 items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((n) =>
            n.children ? (
              <div key={n.href} className="group/menu relative">
                <Link href={n.href} className="flex items-center gap-1 rounded-xl px-3 py-2 text-[15px] font-medium text-[#4a5878] transition hover:bg-[#eef4fe] hover:text-[#0a1b4d] group-focus-within/menu:text-[#0a1b4d]">
                  {n.label}
                  <svg viewBox="0 0 20 20" className="h-4 w-4 transition group-hover/menu:rotate-180" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </Link>
                <div className="invisible absolute left-0 top-full pt-2 opacity-0 transition group-focus-within/menu:visible group-focus-within/menu:opacity-100 group-hover/menu:visible group-hover/menu:opacity-100">
                  <div className={join("grid gap-1 rounded-3xl border border-[#e2e8f2] bg-white p-2 shadow-2xl shadow-[#0a1b4d]/15", n.children.length > 6 ? "w-[560px] grid-cols-2" : "w-[300px]")}>
                    {n.children.map((c) => (
                      <Link key={c.href} href={c.href} className="block rounded-2xl px-4 py-3 hover:bg-[#eef4fe]">
                        <span className="block text-[15px] font-semibold text-[#0a1b4d]">{c.label}</span>
                        {c.detail && <span className="mt-0.5 block text-[13px] text-[#4a5878]">{c.detail}</span>}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <Link key={n.href} href={n.href} className="rounded-xl px-3 py-2 text-[15px] font-medium text-[#4a5878] transition hover:bg-[#eef4fe] hover:text-[#0a1b4d]">
                {n.label}
              </Link>
            ),
          )}
        </nav>
        <div className="ml-auto hidden items-center gap-2 lg:flex">
          <a href={`${APP_URL}/login`} className="rounded-xl px-3 py-2 text-[15px] font-semibold text-[#0a1b4d] hover:bg-[#eef4fe]">
            Sign in
          </a>
          <Btn href={LAUNCH.status === "live" && LAUNCH.appStoreUrl ? LAUNCH.appStoreUrl : "/download"} className="h-10 rounded-xl px-4 text-sm">
            {LAUNCH.status === "live" ? "Download" : "Get early access"}
          </Btn>
        </div>
        {/* Mobile menu without client JavaScript */}
        <details className="group relative ml-auto lg:hidden">
          <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-xl text-[#0a1b4d] hover:bg-[#eef4fe] [&::-webkit-details-marker]:hidden" aria-label="Menu">
            <svg viewBox="0 0 24 24" className="h-6 w-6 group-open:hidden" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <svg viewBox="0 0 24 24" className="hidden h-6 w-6 group-open:block" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </summary>
          <div className="absolute right-0 top-12 max-h-[80dvh] w-[min(20rem,calc(100vw-2.5rem))] overflow-y-auto rounded-3xl border border-[#e2e8f2] bg-white p-2 shadow-2xl shadow-[#0a1b4d]/15">
            {NAV.map((n) =>
              n.children ? (
                <div key={n.href} className="border-b border-[#e2e8f2] py-2 last:border-0">
                  <Link href={n.href} className="block px-4 pb-1 pt-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-[#0066f5]">
                    {n.label}
                  </Link>
                  {n.children.map((c) => (
                    <Link key={c.href} href={c.href} className="block rounded-2xl px-4 py-2.5 text-[15px] font-medium text-[#0a1b4d] hover:bg-[#eef4fe]">
                      {c.label}
                    </Link>
                  ))}
                </div>
              ) : (
                <Link key={n.href} href={n.href} className="block rounded-2xl px-4 py-3 text-[15px] font-medium text-[#0a1b4d] hover:bg-[#eef4fe]">
                  {n.label}
                </Link>
              ),
            )}
            <a href={`${APP_URL}/login`} className="block rounded-2xl px-4 py-3 text-[15px] font-medium text-[#0a1b4d] hover:bg-[#eef4fe]">
              Sign in
            </a>
            <Btn href="/download" className="mt-1 w-full">
              {LAUNCH.status === "live" ? "Download" : "Get early access"}
            </Btn>
          </div>
        </details>
      </Container>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden bg-[#0a1b4d] text-white">
      <PlateRings className="absolute -right-24 -top-24 h-96 w-96 text-white/[0.04]" />
      <Container className="relative py-16">
        <div className="grid gap-12 xl:grid-cols-[1fr_3fr]">
          <div>
            <Image src="/icons/logo-horizontal-white.svg" alt="Point & Eat" width={170} height={40} className="h-9 w-auto" />
            <p className="mt-4 max-w-xs text-[15px] leading-relaxed text-white/70">Point your camera at your plate. Get calories and macros in seconds.</p>
            <p className="mt-6 text-sm text-white/60">
              Questions?{" "}
              <a className="font-semibold text-white underline-offset-4 hover:underline" href={`mailto:${COMPANY.supportEmail}`}>
                {COMPANY.supportEmail}
              </a>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 xl:grid-cols-5">
            {FOOTER.map((col) => (
              <div key={col.title}>
                <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em] text-white/50">{col.title}</h3>
                <ul className="mt-4 space-y-2.5">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="text-[15px] text-white/85 hover:text-white">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-14 space-y-3 border-t border-white/10 pt-8 text-[13px] leading-relaxed text-white/55">
          <p>{DISCLAIMER_SHORT}</p>
          <p>
            © {new Date().getFullYear()} {COMPANY.legalName}, a {COMPANY.state} limited liability company · {COMPANY.address}
          </p>
          <p>Apple and the Apple logo are trademarks of Apple Inc. App Store is a service mark of Apple Inc.</p>
        </div>
      </Container>
    </footer>
  );
}

/** Full-width brand gradient band with the plate-ring motif. */
export function CtaBand({ title, body, children }: { title: ReactNode; body?: ReactNode; children?: ReactNode }) {
  return (
    <section className="py-16 sm:py-24">
      <Container>
        <div className="brand-gradient relative overflow-hidden rounded-[36px] px-6 py-14 text-center text-white sm:px-16 sm:py-20">
          <PlateRings className="absolute -left-20 -top-24 h-80 w-80 text-white/10" />
          <PlateRings className="absolute -bottom-28 -right-16 h-96 w-96 text-white/10" />
          <div className="relative mx-auto max-w-2xl">
            <H2 className="text-white">{title}</H2>
            {body && <p className="mx-auto mt-4 max-w-xl text-lg text-white/80">{body}</p>}
            <div className="mt-8 flex justify-center">{children ?? <GetAppButtons light />}</div>
          </div>
        </div>
      </Container>
    </section>
  );
}

export function PageHero({ eyebrow, title, lead, children, image, imageAlt }: { eyebrow?: string; title: ReactNode; lead?: ReactNode; children?: ReactNode; image?: string; imageAlt?: string }) {
  return (
    <section className="relative overflow-hidden bg-[linear-gradient(180deg,#eef4fe,#ffffff)]">
      <PlateRings className="absolute -right-32 -top-32 h-[28rem] w-[28rem] text-[#0066f5]/[0.06]" />
      <Container className={join("relative grid items-center gap-10 py-14 sm:py-20", image && "lg:grid-cols-2")}>
        <div className={join(!image && "mx-auto max-w-3xl text-center")}>
          {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
          <H1 className="mt-3 text-[#0a1b4d]">{title}</H1>
          {lead && <Lead className={join("mt-5", !image && "mx-auto max-w-2xl")}>{lead}</Lead>}
          {children && <div className={join("mt-8", !image && "flex justify-center")}>{children}</div>}
        </div>
        {image && (
          <div className="relative aspect-[4/3] overflow-hidden rounded-[32px] shadow-2xl shadow-[#0a1b4d]/15">
            <Image src={image} alt={imageAlt ?? ""} fill priority sizes="(max-width: 1024px) 100vw, 560px" className="object-cover" />
          </div>
        )}
      </Container>
    </section>
  );
}

export function Faq({ items, title = "Questions, answered" }: { items: Array<{ q: string; a: ReactNode }>; title?: string }) {
  return (
    <section className="py-16 sm:py-24">
      <Container className="max-w-3xl">
        <H2 className="text-center text-[#0a1b4d]">{title}</H2>
        <div className="mt-10 divide-y divide-[#e2e8f2] rounded-[28px] border border-[#e2e8f2] bg-white">
          {items.map((f) => (
            <details key={f.q} className="group px-6 py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-semibold text-[#0a1b4d] [&::-webkit-details-marker]:hidden">
                {f.q}
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#eef4fe] text-[#0066f5] transition group-open:rotate-45" aria-hidden>
                  +
                </span>
              </summary>
              <div className="mt-3 text-[16px] leading-relaxed text-[#4a5878]">{f.a}</div>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export function Breadcrumbs({ items }: { items: Array<{ href: string; label: string }> }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm text-[#4a5878]">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((it, i) => (
          <li key={it.href} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden>/</span>}
            {i === items.length - 1 ? <span className="font-medium text-[#0a1b4d]">{it.label}</span> : <Link href={it.href} className="hover:text-[#0066f5]">{it.label}</Link>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Check({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={join("h-5 w-5 shrink-0", className)} fill="none" aria-hidden>
      <circle cx="10" cy="10" r="10" fill="#d6e6fd" />
      <path d="M6 10.2l2.6 2.6L14 7.4" stroke="#0066f5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
