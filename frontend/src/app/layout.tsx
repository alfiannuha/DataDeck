import { ServiceWorkerRegistration } from "@/components/shared/service-worker-registration";
import { ThemeProvider } from "@/components/shared/theme-provider";
import { IconProvider } from "@/components/shared/icon-provider";
import { RuntimeGate } from "@/components/shared/runtime-gate";
import { THEME_BOOTSTRAP_SCRIPT } from "@/lib/theme";

import { AppProviders } from "./providers";
import {
  metadata as pwaMetadata,
  viewport as pwaViewport,
} from "./pwa-metadata";
import "./globals.css";

export const metadata = pwaMetadata;
export const viewport = pwaViewport;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
        />
      </head>
      <body>
        <AppProviders>
          <ThemeProvider />
          <IconProvider />
          <RuntimeGate>{children}</RuntimeGate>
        </AppProviders>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
