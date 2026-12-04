import { beforeEach, describe, expect, it } from "vitest";

import {
  APP_ICONS,
  APP_ICON_STORAGE_KEY,
  DEFAULT_APP_ICON_ID,
  getAppIcon,
  readAppIconId,
  writeAppIconId,
  applyAppIcon,
} from "./app-icon";

beforeEach(() => {
  window.localStorage.clear();
  document.head.innerHTML = "";
});

describe("app icon catalog", () => {
  it("uses black-blue-accent as the default/primary and includes black", () => {
    expect(DEFAULT_APP_ICON_ID).toBe("black-blue-accent");
    expect(APP_ICONS.map((i) => i.id)).toEqual(["black-blue-accent", "black"]);
    // Every entry has the three URLs the picker needs (preview + favicon + apple).
    for (const icon of APP_ICONS) {
      expect(icon.preview).toContain(`/icons/${icon.id}/`);
      expect(icon.favicon).toContain(`/icons/${icon.id}/`);
      expect(icon.appleTouch).toContain(`/icons/${icon.id}/`);
    }
  });

  it("getAppIcon falls back to the primary for unknown/null", () => {
    expect(getAppIcon("does-not-exist").id).toBe(DEFAULT_APP_ICON_ID);
    expect(getAppIcon(null).id).toBe(DEFAULT_APP_ICON_ID);
    expect(getAppIcon("black").id).toBe("black");
  });

  it("persists and reads a valid icon id, ignoring invalid values", () => {
    expect(readAppIconId()).toBe(DEFAULT_APP_ICON_ID);
    writeAppIconId("black");
    expect(window.localStorage.getItem(APP_ICON_STORAGE_KEY)).toBe("black");
    expect(readAppIconId()).toBe("black");
    window.localStorage.setItem(APP_ICON_STORAGE_KEY, "nonsense");
    expect(readAppIconId()).toBe(DEFAULT_APP_ICON_ID);
  });

  it("applyAppIcon rewrites the favicon and apple-touch link tags", () => {
    applyAppIcon(getAppIcon("black"));
    const favicon = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const apple = document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    expect(favicon?.href).toContain("/icons/black/favicon/");
    expect(apple?.href).toContain("/icons/black/favicon/");

    // Switching updates the same tags (no duplicates).
    applyAppIcon(getAppIcon("black-blue-accent"));
    expect(document.head.querySelectorAll('link[rel="icon"]').length).toBe(1);
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toContain(
      "/icons/black-blue-accent/",
    );
  });
});
