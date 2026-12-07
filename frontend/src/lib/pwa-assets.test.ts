import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { metadata, viewport } from "@/app/pwa-metadata";

const root = process.cwd();

// DataDeck is a native desktop app (Tauri) with no web/PWA install surface, so
// the manifest and service worker are intentionally gone. These tests guard the
// remaining document metadata (icons + theme) that the desktop webview uses.
describe("Document metadata", () => {
  it("does not advertise a web/PWA install manifest", () => {
    expect(metadata.manifest).toBeUndefined();
    const apple = metadata.appleWebApp as { capable?: boolean } | undefined;
    expect(apple?.capable).not.toBe(true);
    expect(existsSync(path.join(root, "public/manifest.json"))).toBe(false);
    expect(existsSync(path.join(root, "public/sw.js"))).toBe(false);
  });

  it("references the primary (black-blue-accent) icon set on disk", () => {
    const iconsField = metadata.icons as { icon?: unknown[] } | undefined;
    const icons = (iconsField?.icon ?? []) as (string | { url: string | URL })[];
    const iconUrls = icons.map((icon) =>
      typeof icon === "string" ? icon : String(icon.url),
    );
    expect(iconUrls.some((u) => u.includes("/icons/black-blue-accent/"))).toBe(true);
    for (const url of iconUrls) {
      expect(existsSync(path.join(root, "public", url))).toBe(true);
    }
  });

  it("sets theme-aware theme colors for the webview", () => {
    expect(viewport.themeColor).toEqual([
      { media: "(prefers-color-scheme: light)", color: "#f6f6f7" },
      { media: "(prefers-color-scheme: dark)", color: "#09090b" },
    ]);
    expect(viewport.colorScheme).toBe("light dark");
  });
});
