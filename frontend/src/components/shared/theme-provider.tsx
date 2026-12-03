"use client";

import { useEffect } from "react";

import { initThemeStore, useThemeStore } from "@/store/useThemeStore";

/**
 * Wires the theme store to the DOM: hydrates the persisted preference on mount
 * and listens for OS appearance changes while the preference is `system`, so the
 * UI updates live without a reload. Renders nothing.
 */
export function ThemeProvider() {
  useEffect(() => {
    initThemeStore();

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => useThemeStore.getState().syncSystem();
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  return null;
}

/** Enable the limited color transition briefly when the user changes theme. */
export function withThemeTransition(action: () => void): void {
  const root = document.documentElement;
  root.classList.add("theme-transition");
  action();
  window.setTimeout(() => root.classList.remove("theme-transition"), 160);
}
