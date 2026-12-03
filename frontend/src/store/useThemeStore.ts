"use client";

import { create } from "zustand";

import {
  readThemePreference,
  resolveTheme,
  systemPrefersDark,
  writeThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

interface ThemeStore {
  /** User's explicit preference. */
  preference: ThemePreference;
  /** Theme actually applied to the DOM (never stored). */
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  /** Recompute the resolved theme from the OS (used while preference=system). */
  syncSystem: () => void;
}

function applyToDom(resolved: ResolvedTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
}

export const useThemeStore = create<ThemeStore>((set, get) => ({
  // SSR-safe defaults; the bootstrap script has already set the class, and the
  // ThemeProvider hydrates the real preference on mount.
  preference: "system",
  resolved: "light",

  setPreference(preference) {
    writeThemePreference(preference);
    const resolved = resolveTheme(preference, systemPrefersDark());
    applyToDom(resolved);
    set({ preference, resolved });
  },

  syncSystem() {
    if (get().preference !== "system") return;
    const resolved = resolveTheme("system", systemPrefersDark());
    if (resolved === get().resolved) return;
    applyToDom(resolved);
    set({ resolved });
  },
}));

/** Hydrate the store from persisted preference + OS. Call once on mount. */
export function initThemeStore(): void {
  const preference = readThemePreference();
  const resolved = resolveTheme(preference, systemPrefersDark());
  applyToDom(resolved);
  useThemeStore.setState({ preference, resolved });
}
