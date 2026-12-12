"use client";
import { useEffect } from "react";

/**
 * Home's hero runs edge to edge under the iOS status bar. iOS tints the
 * status-bar area with the page's theme-color, and the app-wide one is the
 * light page background, which painted a pale fade over the blue hero. While
 * Home is open, the theme-color is the hero's solid top colour instead, so
 * the status bar reads as part of the hero; leaving Home restores it.
 */
export const HERO_TOP = { light: "#0066f5", dark: "#0b45c4" } as const;

export function useHeroStatusBar() {
  useEffect(() => {
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const saved = metas.map((m) => m.content);
    const apply = () => {
      const color = document.documentElement.classList.contains("dark") ? HERO_TOP.dark : HERO_TOP.light;
      metas.forEach((m) => (m.content = color));
    };
    apply();
    // Follow theme switches made while Home is open.
    const observer = new MutationObserver(apply);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      metas.forEach((m, i) => (m.content = saved[i]));
    };
  }, []);
}
