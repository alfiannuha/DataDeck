"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useQueryClient } from "@tanstack/react-query";
import { createDatabase } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { toast } from "@/store/useToastStore";
import { useCreateDatabaseStore } from "@/store/useCreateDatabaseStore";

/**
 * Create an empty database on a connection's server (PostgreSQL/MySQL), so a
 * user can provision a target before importing a DataDeck SQL artifact. Kept
 * intentionally small: name + create, with a clear error/success path.
 */
export function CreateDatabaseDialog() {
  const target = useCreateDatabaseStore((state) => state.target);
  if (!target) return null;
  return <CreateDatabaseDialogBody target={target} />;
}

function CreateDatabaseDialogBody({
  target,
}: {
  target: NonNullable<ReturnType<typeof useCreateDatabaseStore.getState>["target"]>;
}) {
  const close = useCreateDatabaseStore((state) => state.close);
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Database name is required.");
      return;
    }
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await createDatabase(target.connectionId, trimmed);
      await queryClient.invalidateQueries({ queryKey: queryKeys.databases(target.connectionId) });
      toast.success(`Created database ${trimmed}`);
      close();
    } catch (cause) {
      setError(
        cause instanceof ApiClientError ? cause.message : "Failed to create the database.",
      );
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent aria-labelledby="create-database-title" data-testid="create-database-dialog">
        <DialogHeader>
          <DialogTitle id="create-database-title">Create Database</DialogTitle>
          <DialogDescription>
            Create an empty database on <span className="text-foreground">{target.connectionName}</span>.
            You can then import a DataDeck SQL file into it (right-click the new
            database → Import SQL / Restore).
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1">
          <Label htmlFor="create-database-name">Database name</Label>
          <Input
            id="create-database-name"
            autoFocus
            value={name}
            placeholder="appdb"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
            }}
            aria-invalid={Boolean(error)}
            data-testid="create-database-name"
            disabled={busy}
          />
          {error ? (
            <p role="alert" className="text-xs text-destructive" data-testid="create-database-error">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy} data-testid="create-database-submit">
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                Creating…
              </>
            ) : (
              "Create"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
