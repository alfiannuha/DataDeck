"use client";

import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { useUpdateStore } from "@/store/useUpdateStore";
import { BUILD_INFO } from "@/lib/build-info";
import { releasePageUrl } from "@/lib/app-config";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * In-app update flow (PRF v0.5.2). Mirrors the GitHub "latest release": shows the
 * new version, streams + SHA-256-verifies the platform asset, then opens the
 * official release page to finish. DataDeck does NOT replace its own running
 * binary in place (unsafe across platforms), so it never claims the update was
 * installed — only that the download was verified.
 */
export function UpdateDialog() {
  const status = useUpdateStore((s) => s.status);
  const latest = useUpdateStore((s) => s.latest);
  const progress = useUpdateStore((s) => s.progress);
  const error = useUpdateStore((s) => s.error);
  const open = useUpdateStore((s) => s.dialogOpen);
  const closeDialog = useUpdateStore((s) => s.closeDialog);
  const openDialog = useUpdateStore((s) => s.openDialog);
  const remindLater = useUpdateStore((s) => s.remindLater);
  const startUpdate = useUpdateStore((s) => s.startUpdate);
  const dismissError = useUpdateStore((s) => s.dismissError);

  const latestVersion = latest?.tag_name ?? null;
  const upToDate = status === "idle" && !latest;
  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : null;

  const statusIcon =
    status === "ready" ? (
      <CheckCircle2 size={18} className="text-success" aria-hidden="true" />
    ) : status === "error" ? (
      <AlertCircle size={18} className="text-destructive" aria-hidden="true" />
    ) : status === "downloading" ? (
      <ArrowDownToLine size={18} className="text-info" aria-hidden="true" />
    ) : status === "verifying" ? (
      <ShieldCheck size={18} className="text-info" aria-hidden="true" />
    ) : upToDate ? (
      <CheckCircle2 size={18} className="text-success" aria-hidden="true" />
    ) : (
      <Sparkles size={18} className="text-primary" aria-hidden="true" />
    );

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? openDialog() : closeDialog())}>
      <DialogContent aria-labelledby="update-title" data-testid="update-dialog">
        <DialogHeader>
          <div className="flex items-center gap-2">
            {statusIcon}
            <DialogTitle id="update-title">
              {status === "ready"
                ? "Update Verified"
                : status === "error"
                  ? "Update Failed"
                  : upToDate
                    ? "You’re Up to Date"
                    : "New Update Available!"}
            </DialogTitle>
          </div>
          <DialogDescription>
            {status === "ready"
              ? "The download was verified. Open the release page to finish installing the new version."
              : status === "downloading"
                ? "Downloading update…"
                : status === "verifying"
                  ? "Verifying update…"
                  : upToDate
                    ? `DataDeck v${BUILD_INFO.version} is the latest version.`
                    : "A newer version of DataDeck is ready to install."}
          </DialogDescription>
        </DialogHeader>

        {(status === "available" || status === "idle") && !upToDate && (
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            <p>
              Current Version: <span className="text-foreground">{BUILD_INFO.version}</span>
            </p>
            <p>
              Latest Version: <span className="text-foreground">{latestVersion}</span>
            </p>
            {latest?.published_at ? (
              <p className="text-subtle-foreground">
                Published {new Date(latest.published_at).toLocaleDateString()}
              </p>
            ) : null}
          </div>
        )}

        {status === "downloading" && (
          <div className="flex flex-col gap-2" role="status" aria-live="polite">
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: percent === null ? "100%" : `${percent}%`, opacity: percent === null ? 0.5 : 1 }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {percent === null
                ? "Downloading…"
                : `${percent}% (${formatBytes(progress!.received)} / ${formatBytes(progress!.total)})`}
            </p>
          </div>
        )}

        {status === "verifying" && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status" aria-live="polite">
            <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            Checking the SHA-256 checksum before continuing…
          </p>
        )}

        {status === "ready" && latest?.body ? (
          <div className="max-h-60 overflow-auto rounded border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <p className="mb-1 font-medium text-foreground">What’s New</p>
            <pre className="whitespace-pre-wrap font-sans">{latest.body}</pre>
          </div>
        ) : null}

        {status === "error" && (
          <p className="text-xs text-destructive" role="alert">
            {error ?? "The update could not be completed."}
          </p>
        )}

        <DialogFooter>
          {upToDate ? (
            <Button onClick={closeDialog}>Close</Button>
          ) : status === "available" || status === "idle" ? (
            <>
              <Button variant="ghost" onClick={remindLater}>
                Remind Me Later
              </Button>
              <Button data-testid="update-now" onClick={() => void startUpdate()}>
                Update Now
              </Button>
            </>
          ) : status === "ready" ? (
            <>
              <Button variant="ghost" onClick={closeDialog} data-testid="update-close">
                Close
              </Button>
              {latestVersion ? (
                <a
                  href={releasePageUrl(latestVersion)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="update-open-release"
                  className={buttonVariants({ variant: "default", size: "default" })}
                >
                  Open Release Page
                </a>
              ) : null}
            </>
          ) : status === "error" ? (
            <>
              <Button variant="ghost" onClick={closeDialog}>
                Close
              </Button>
              <Button onClick={dismissError}>Retry</Button>
            </>
          ) : (
            <Button variant="ghost" onClick={closeDialog} disabled>
              Please wait…
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
