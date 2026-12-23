"use client";
import { NATIVE } from "@/lib/native/flag";
import { canGoBack } from "@/lib/native/shell";
import { clsx, type ClassValue } from "clsx";
import { ChevronLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "lg" | "icon";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-deep active:bg-primary-deep shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_8px_18px_-8px_rgb(0_102_245/0.6)]",
  secondary: "bg-muted text-fg hover:bg-line/60",
  ghost: "bg-transparent text-fg hover:bg-muted",
  danger: "bg-danger text-white hover:opacity-90",
  outline: "border border-line bg-card text-fg hover:bg-muted",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-sm rounded-xl",
  md: "h-11 px-4 text-[15px] rounded-2xl",
  lg: "h-14 px-6 text-base rounded-2xl",
  icon: "h-10 w-10 rounded-full",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, className, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      className={cn(
        "inline-flex select-none items-center justify-center gap-2 font-semibold transition-[transform,background-color,opacity] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        variants[variant],
        sizes[size],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-[var(--radius-card)] border border-line bg-card shadow-[var(--shadow)]", className)} {...props}>
      {children}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={cn(
        "h-12 w-full rounded-2xl border border-line bg-elevated px-4 text-base text-fg placeholder:text-fg-subtle outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        "w-full rounded-2xl border border-line bg-elevated px-4 py-3 text-base text-fg placeholder:text-fg-subtle outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15",
        className,
      )}
      {...props}
    />
  );
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn("h-12 w-full appearance-none rounded-2xl border border-line bg-elevated px-4 text-base text-fg outline-none focus:border-primary focus:ring-4 focus:ring-primary/15", className)}
      {...props}
    >
      {children}
    </select>
  );
});

export function Label({ children, htmlFor, className }: { children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <label htmlFor={htmlFor} className={cn("mb-1.5 block text-[13px] font-medium text-fg-muted", className)}>
      {children}
    </label>
  );
}

export function Field({ label, htmlFor, hint, children, className }: { label: string; htmlFor?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="mt-1 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled, id }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-primary" : "bg-line")}
    >
      <span className={cn("absolute left-0 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[22px]" : "translate-x-0.5")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className, size = "md" }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: ReactNode }>; className?: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" className={cn("segmented flex rounded-2xl bg-muted p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex-1 rounded-xl font-semibold transition",
            size === "sm" ? "h-8 text-[13px]" : "h-10 text-sm",
            value === o.value ? "bg-card text-fg shadow-sm" : "text-fg-muted",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} aria-hidden />;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-fg-muted", className)} aria-label="Loading" />;
}

export function Tag({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "primary" | "success" | "warning"; className?: string }) {
  const tones = {
    neutral: "bg-muted text-fg-muted",
    primary: "bg-primary-soft text-primary dark:text-primary-bright",
    success: "bg-success/10 text-success",
    warning: "bg-warning/10 text-warning",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", tones[tone], className)}>{children}</span>;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary dark:text-primary-bright">{icon}</div>}
      <h3 className="font-display text-lg font-bold">{title}</h3>
      {body && <div className="mt-1 max-w-xs text-sm text-fg-muted">{body}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, back, action, subtitle }: { title: string; back?: string | true; action?: ReactNode; subtitle?: ReactNode }) {
  const router = useRouter();
  return (
    <header className="pt-safe sticky top-0 z-20 bg-bg/90 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-4">
        {back &&
          (typeof back === "string" && !NATIVE ? (
            <Link href={back} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted" aria-label="Back">
              <ChevronLeft className="h-6 w-6" />
            </Link>
          ) : (
            <button onClick={() => (NATIVE && !canGoBack() ? router.replace(typeof back === "string" ? back : "/") : router.back())} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted" aria-label="Back">
              <ChevronLeft className="h-6 w-6" />
            </button>
          ))}
        <div className="min-w-0 flex-1">
          <h1 className="font-display truncate text-[21px] font-bold leading-tight">{title}</h1>
          {subtitle && <p className="-mt-0.5 truncate text-xs text-fg-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
    </header>
  );
}

export function ListRow({ icon, title, subtitle, right, href, onClick, danger }: { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; right?: ReactNode; href?: string; onClick?: () => void; danger?: boolean }) {
  const inner = (
    <>
      {icon && <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", danger ? "bg-danger/10 text-danger" : "bg-primary-soft text-primary dark:text-primary-bright")}>{icon}</span>}
      <span className="min-w-0 flex-1 text-left">
        <span className={cn("block truncate text-[15px] font-medium", danger && "text-danger")}>{title}</span>
        {subtitle && <span className="block truncate text-xs text-fg-muted">{subtitle}</span>}
      </span>
      {right}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-4 py-3 transition hover:bg-muted/60 active:bg-muted";
  if (href) return <Link href={href} className={cls}>{inner}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export function Section({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      {title && <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">{title}</h2>}
      {children}
    </section>
  );
}
