/**
 * App icon catalog (v0.6.6). Each entry maps a human label to a directory under
 * `/public/icons/<id>/` that contains favicon/, png/, svg/ variants. The
 * Appearance → App icon picker renders directly from APP_ICONS, so adding a new
 * directory here makes it appear in Settings automatically.
 */
export type AppIconId = string;

export interface AppIconSet {
  id: AppIconId;
  /** Display name in the picker. */
  label: string;
  /** Short description shown under the name. */
  description: string;
  /**
   * Favicon URL for `rel="icon"` (any modern browser). 32px is the most widely
   * supported favicon size.
   */
  favicon: string;
  /** Apple touch icon (180px). */
  appleTouch: string;
  /** Square preview used in the Settings picker. */
  preview: string;
}

/**
 * Ordered catalog. The first entry is the primary/default app icon
 * (black-blue-accent); the second is the secondary (black). New icon sets can be
 * appended and will show up in Settings with a live preview.
 */
export const APP_ICONS: AppIconSet[] = [
  {
    id: "black-blue-accent",
    label: "Blue accent",
    description: "Black mark with a blue accent (primary).",
    favicon: "/icons/black-blue-accent/favicon/favicon-32x32.png",
    appleTouch: "/icons/black-blue-accent/favicon/apple-touch-icon.png",
    preview: "/icons/black-blue-accent/png/datadeck-black-blue-accent-192.png",
  },
  {
    id: "black",
    label: "Black",
    description: "Monochrome black mark (secondary).",
    favicon: "/icons/black/favicon/favicon-32x32.png",
    appleTouch: "/icons/black/favicon/apple-touch-icon.png",
    preview: "/icons/black/png/datadeck-black-192.png",
  },
];

export const DEFAULT_APP_ICON_ID: AppIconId = APP_ICONS[0]!.id;

export const APP_ICON_STORAGE_KEY = "datadeck.appIcon";

export function getAppIcon(id: string | null | undefined): AppIconSet {
  return APP_ICONS.find((icon) => icon.id === id) ?? APP_ICONS[0]!;
}

export function readAppIconId(): AppIconId {
  try {
    const raw = window.localStorage.getItem(APP_ICON_STORAGE_KEY);
    return raw && APP_ICONS.some((icon) => icon.id === raw) ? raw : DEFAULT_APP_ICON_ID;
  } catch {
    return DEFAULT_APP_ICON_ID;
  }
}

export function writeAppIconId(id: AppIconId): void {
  try {
    window.localStorage.setItem(APP_ICON_STORAGE_KEY, id);
  } catch {
    /* ignore storage errors */
  }
}

/**
 * Apply an icon set to the live document: rewrites the favicon and apple-touch
 * link tags. Styled by updating existing tags (or creating them) so the browser
 * picks up the change immediately without a reload.
 */
export function applyAppIcon(icon: AppIconSet): void {
  if (typeof document === "undefined") return;
  ensureLink("icon", icon.favicon, ["image/png", "32x32"]);
  ensureLink("apple-touch-icon", icon.appleTouch);
}

function ensureLink(rel: string, href: string, sizes?: [string, string]): void {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  link.href = href;
  if (sizes) {
    link.type = sizes[0]!;
    link.sizes = sizes[1]!;
  }
}
