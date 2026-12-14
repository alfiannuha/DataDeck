"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
} from "lucide-react";

import { useUpdateStore } from "@/store/useUpdateStore";
import { BUILD_INFO } from "@/lib/build-info";
import { releasePageUrl } from "@/lib/app-config";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/shared/markdown";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * In-app update flow (v0.6.4). The backend performs the check, download, SHA-256
 * verification, atomic install and re-exec; the dialog drives that flow and
 * reports the real state. It never claims success — success is confirmed by the
 * app coming back on the new version (see the post-restart health check).
 */
export function UpdateDialog() {
  const status = useUpdateStore((s) => s.status);
  const latest = useUpdateStore((s) => s.latest);
  const assetUnavailable = useUpdateStore((s) => s.assetUnavailable);
  const error = useUpdateStore((s) => s.error);
  const progress = useUpdateStore((s) => s.progress);
  const open = useUpdateStore((s) => s.dialogOpen);
  const closeDialog = useUpdateStore((s) => s.closeDialog);
  const openDialog = useUpdateStore((s) => s.openDialog);
  const remindLater = useUpdateStore((s) => s.remindLater);
  const startUpdate = useUpdateStore((s) => s.startUpdate);
  const dismissError = useUpdateStore((s) => s.dismissError);

  const latestVersion = latest?.latest_version ?? null;
  const upToDate = status === "idle" && !latest;
  const busy = status === "installing" || status === "restarting";

  const statusIcon =
    status === "error" ? (
      <AlertCircle size={18} className="text-destructive" aria-hidden="true" />
    ) : status === "installing" || status === "restarting" ? (
      <Loader2 size={18} className="animate-spin text-info" aria-hidden="true" />
    ) : upToDate ? (
      <CheckCircle2 size={18} className="text-success" aria-hidden="true" />
    ) : assetUnavailable ? (
      <AlertCircle size={18} className="text-warning" aria-hidden="true" />
    ) : (
      <Download size={18} className="text-primary" aria-hidden="true" />
    );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return; // never dismiss mid-install
        if (next) openDialog();
        else closeDialog();
      }}
    >
      <DialogContent aria-labelledby="update-title" data-testid="update-dialog">
        <DialogHeader>
          <div className="flex items-center gap-2">
            {statusIcon}
            <DialogTitle id="update-title">
              {status === "error"
                ? "Update Failed"
                : status === "installing"
                  ? "Installing Update…"
                  : status === "restarting"
                    ? "Restarting DataDeck…"
                    : upToDate
                      ? "You’re Up to Date"
                      : assetUnavailable
                        ? "Update Unavailable"
                        : "New Update Available!"}
            </DialogTitle>
          </div>
          <DialogDescription>
            {status === "error"
              ? "The update could not be completed. Your current version keeps working."
              : status === "installing"
                ? "Downloading and verifying the update, then installing it…"
                : status === "restarting"
                  ? "DataDeck is restarting on the new version. This page will reconnect shortly."
                  : upToDate
                    ? `DataDeck v${BUILD_INFO.version} is the latest version.`
                    : assetUnavailable
                      ? "No prebuilt update is available for your platform. Open the release page to download manually."
                      : "A newer version of DataDeck is ready to install."}
          </DialogDescription>
        </DialogHeader>

        {(status === "available" || status === "idle") && !upToDate && latest && (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            <p>
              Current Version: <span className="text-foreground">{BUILD_INFO.version}</span>
            </p>
            <p>
              Latest Version: <span className="text-foreground">{latest.latest_version}</span>
            </p>
            {latest.published_at ? (
              <p className="text-subtle-foreground">
                Published {new Date(latest.published_at).toLocaleDateString()}
              </p>
            ) : null}
          </div>
        )}

        {busy && (
          <div className="flex items-center gap-2 rounded border border-border bg-muted/40 p-3 text-xs text-muted-foreground" role="status" aria-live="polite">
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            {status === "installing"
              ? progress !== null && progress > 0
                ? `Downloading and installing… ${progress}%`
                : "Verifying and installing the update…"
              : "Waiting for the new version to come up…"}
          </div>
        )}

        {(status === "available" || upToDate) && latest?.release_notes ? (
          <div className="max-h-56 overflow-auto rounded border border-border bg-muted/40 p-3">
            <p className="mb-1 text-xs font-medium text-foreground">What’s New</p>
            <Markdown source={latest.release_notes} />
          </div>
        ) : null}

        {status === "error" && (
          <p className="text-xs text-destructive" role="alert">
            {error ?? "The update could not be completed."}
          </p>
        )}

        <DialogFooter>
          {busy ? (
            <Button variant="ghost" disabled>
              <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
              Please wait…
            </Button>
          ) : status === "error" ? (
            <>
              <Button variant="ghost" onClick={closeDialog}>
                Close
              </Button>
              <Button onClick={dismissError}>Back</Button>
            </>
          ) : upToDate ? (
            <Button onClick={closeDialog}>Close</Button>
          ) : assetUnavailable ? (
            <>
              <Button variant="ghost" onClick={closeDialog}>
                Close
              </Button>
              {latestVersion ? (
                <a
                  href={releasePageUrl(latestVersion)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-accent-foreground"
                >
                  Open Release Page
                </a>
              ) : null}
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={remindLater}>
                Remind Me Later
              </Button>
              <Button data-testid="update-now" onClick={() => void startUpdate()}>
                Update to {latestVersion}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
