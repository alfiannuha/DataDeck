import { describe, expect, it } from "vitest";

import {
  isThemePreference as isPref,
  readThemePreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  writeThemePreference,
} from "./theme";

describe("theme preference", () => {
  it("validates preference values", () => {
    expect(isPref("system")).toBe(true);
    expect(isPref("light")).toBe(true);
    expect(isPref("dark")).toBe(true);
    expect(isPref("sepia")).toBe(false);
    expect(isPref(null)).toBe(false);
  });

  it("resolves system preference from OS appearance", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("defaults to system and persists the explicit preference", () => {
    window.localStorage.clear();
    expect(readThemePreference()).toBe("system");
    writeThemePreference("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(readThemePreference()).toBe("dark");
    writeThemePreference("system");
    expect(readThemePreference()).toBe("system");
  });

  it("ignores an invalid stored value", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "neon");
    expect(readThemePreference()).toBe("system");
  });
});
