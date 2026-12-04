"use client";

import { BUILD_INFO } from "@/lib/build-info";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ThemeSelector } from "./theme-selector";
import { IconSelector } from "./icon-selector";

/**
 * Application settings (PRF v0.6.2). Currently hosts Appearance (theme) and an
 * About section; structured so future settings can be added as sections.
 */
export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg"
        aria-labelledby="settings-title"
        data-testid="settings-dialog"
      >
        <DialogHeader>
          <DialogTitle id="settings-title">Settings</DialogTitle>
          <DialogDescription>
            Personalize how DataDeck looks and behaves.
          </DialogDescription>
        </DialogHeader>

        <section className="flex flex-col gap-3 border-b border-border pb-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Appearance</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Choose how DataDeck looks on your device. System follows your OS
              appearance.
            </p>
          </div>
          <ThemeSelector />
        </section>

        <section className="flex flex-col gap-3 border-b border-border py-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">App icon</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Choose the icon shown in your browser tab and when saving DataDeck
              as an app.
            </p>
          </div>
          <IconSelector />
        </section>

        <section className="flex flex-col gap-1 pt-4">
          <h3 className="text-sm font-semibold text-foreground">About</h3>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            <dt className="text-muted-foreground">Version</dt>
            <dd className="text-foreground">{BUILD_INFO.version}</dd>
            <dt className="text-muted-foreground">Channel</dt>
            <dd className="text-foreground">{BUILD_INFO.channel}</dd>
            <dt className="text-muted-foreground">Commit</dt>
            <dd className="truncate text-foreground" title={BUILD_INFO.commit}>
              {BUILD_INFO.commit}
            </dd>
          </dl>
        </section>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
