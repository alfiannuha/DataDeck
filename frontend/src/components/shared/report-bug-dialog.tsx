"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buildNewIssueUrl } from "@/lib/report-bug";

/**
 * Report-a-bug confirmation (PRF v0.5.2). Explains the redirect, then opens the
 * GitHub New Issue page with a prefilled title/description. The user must still
 * press Create on GitHub; nothing is submitted automatically and no token is
 * requested.
 */
export function ReportBugDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  function report() {
    window.open(buildNewIssueUrl(), "_blank", "noopener,noreferrer");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-labelledby="report-bug-title" data-testid="report-bug-dialog">
        <DialogHeader>
          <DialogTitle id="report-bug-title">Report a Bug</DialogTitle>
          <DialogDescription>
            Found something that doesn’t work as expected?
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <p>
            You will be redirected to the official DataDeck GitHub Issues page.
          </p>
          <p>
            The issue title and description will be prepared automatically from
            your application information. Review and adjust them, then press
            <span className="font-medium text-foreground"> Create</span> on GitHub
            to submit.
          </p>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button data-testid="report-bug-now" onClick={report}>
            Report Now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
