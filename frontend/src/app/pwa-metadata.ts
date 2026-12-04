import type { Metadata, Viewport } from "next";

/**
 * PWA application metadata. The manifest itself is a plain static file at
 * `public/manifest.json` (PRD §7.1); this module only points at it so Next does
 * not also generate a conflicting manifest.
 */
export const metadata: Metadata = {
  title: "DataDeck",
  description: "High performance local-first Web/PWA Database GUI",
  applicationName: "DataDeck",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "DataDeck",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      {
        url: "/icons/black-blue-accent/favicon/favicon.svg",
        type: "image/svg+xml",
      },
      {
        url: "/icons/black-blue-accent/favicon/favicon-32x32.png",
        sizes: "32x32",
        type: "image/png",
      },
      {
        url: "/icons/black-blue-accent/favicon/favicon-16x16.png",
        sizes: "16x16",
        type: "image/png",
      },
    ],
    apple: [
      {
        url: "/icons/black-blue-accent/favicon/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

/** `themeColor` and `colorScheme` live in the viewport export in Next 15. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f6f7" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
  colorScheme: "light dark",
};
