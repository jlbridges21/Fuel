"use client";
import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Drawer } from "vaul";
import { coverTabBar } from "@/lib/native/shell";
import { cn } from "./primitives";

/** Native-feeling bottom sheet (swipe to dismiss, safe-area aware). */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  dismissible = true,
  onClose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  dismissible?: boolean;
  /** Adds a close button in the corner. */
  onClose?: () => void;
}) {
  useEffect(() => (open ? coverTabBar() : undefined), [open]);
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} dismissible={dismissible} repositionInputs={false}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <Drawer.Content
          // Messages such as "Water deleted · Undo" sit above the sheet: using one must not close it.
          onPointerDownOutside={(e) => {
            if ((e.target as Element | null)?.closest?.("[data-sonner-toaster]")) e.preventDefault();
          }}
          className={cn(
            "sheet-safe fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] max-w-xl flex-col rounded-t-[28px] border border-line bg-elevated outline-none",
            className,
          )}
        >
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden />
          <div className={cn("relative px-5 pb-2 pt-3", onClose && "pr-16")}>
            <Drawer.Title className="text-lg font-bold tracking-tight">{title}</Drawer.Title>
            {description ? (
              <Drawer.Description className="text-sm text-fg-muted">{description}</Drawer.Description>
            ) : (
              <Drawer.Description className="sr-only">{title}</Drawer.Description>
            )}
            {onClose && (
              <button onClick={onClose} aria-label="Close" className="absolute right-3 top-0 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-fg">
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
          <div className="pb-safe overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
