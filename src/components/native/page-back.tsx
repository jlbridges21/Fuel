"use client";
import { PageHeader } from "@/components/ui/primitives";
import { NATIVE } from "@/lib/native/flag";

/** The iPhone app has no browser back button, so the public pages it shows get the app's own header. */
export function PageBack({ title }: { title: string }) {
  return NATIVE ? <PageHeader title={title} back="/" /> : null;
}
