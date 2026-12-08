"use client";

import { useRef, useState } from "react";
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
import {
  executeDatabaseImport,
  exportDatabase,
  uploadDatabaseImport,
  type DatabaseExportMode,
} from "@/lib/api/endpoints";
import { downloadBlob } from "@/lib/export/build-export";
import { sanitizeFilenamePart } from "@/lib/export/filename";
import { mutationErrorMessage } from "@/lib/mutation-errors";
import {
  useDatabaseScriptStore,
  type DatabaseScriptTarget,
} from "@/store/useDatabaseScriptStore";
import type { DatabaseImportPreview } from "@/types/api";

const MODES: { value: DatabaseExportMode; label: string; hint: string }[] = [
  { value: "schema_data", label: "Schema + Data", hint: "Tables, constraints and rows" },
  { value: "schema", label: "Schema Only", hint: "Tables, constraints and indexes" },
  { value: "data", label: "Data Only", hint: "INSERT statements only" },
];

/**
 * Database-level export/restore dialogs (PRF-02/T17). The target is the explicit
 * database captured by the context menu — never the active tab or Explorer
 * selection. Export streams a dialect SQL script; restore only accepts a
 * DataDeck export artifact into an empty database, with a preflight step.
 */
export function DatabaseScriptDialogs() {
  const request = useDatabaseScriptStore((state) => state.request);
  if (!request) return null;
  return request.kind === "export" ? (
    <DatabaseExportDialogBody target={request.target} />
  ) : (
    <DatabaseRestoreDialogBody target={request.target} />
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

type ExportStage = "preparing" | "exporting" | "saving";

function DatabaseExportDialogBody({ target }: { target: DatabaseScriptTarget }) {
  const close = useDatabaseScriptStore((state) => state.close);
  const [mode, setMode] = useState<DatabaseExportMode>("schema_data");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<ExportStage>("preparing");
  const [progress, setProgress] = useState<{ received: number; total: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const busyRef = useRef(false);
  const startedAt = useRef<number>(0);
  const timer = useRef<number | null>(null);

  function startTimer() {
    startedAt.current = Date.now();
    setElapsed(0);
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)),
      1000,
    );
  }
  function stopTimer() {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
  }

  async function submit() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setProgress(null);
    setStage("preparing");
    startTimer();
    try {
      setStage("exporting");
      const result = await exportDatabase(
        target.connectionId,
        { database: target.database, mode },
        undefined,
        (p) => setProgress({ received: p.received, total: p.total }),
      );
      setStage("saving");
      const filename =
        result.filename ??
        `${sanitizeFilenamePart(target.database, "database")}_${mode}.sql`;
      const saved = await downloadBlob(result.blob, filename);
      busyRef.current = false;
      setBusy(false);
      stopTimer();
      if (saved) close();
      return;
    } catch (cause) {
      setError(mutationErrorMessage(cause, "Export failed."));
      busyRef.current = false;
      setBusy(false);
      stopTimer();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busyRef.current) close();
      }}
    >
      <DialogContent aria-labelledby="database-export-title" data-testid="database-export-dialog">
        <DialogHeader>
          <DialogTitle id="database-export-title">
            Export Database — {target.database}
          </DialogTitle>
          <DialogDescription>
            {target.engine} · base tables only (views and other objects are excluded).
          </DialogDescription>
        </DialogHeader>

        <fieldset className="flex flex-col gap-1">
          <legend className="text-xs font-medium text-foreground">Export Mode</legend>
          {MODES.map((option) => (
            <label key={option.value} className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="radio"
                name="database-export-mode"
                value={option.value}
                checked={mode === option.value}
                disabled={busy}
                onChange={() => setMode(option.value)}
                data-testid={`database-export-mode-${option.value}`}
              />
              <span className="font-medium">{option.label}</span>
              <span className="text-xs text-muted-foreground">{option.hint}</span>
            </label>
          ))}
        </fieldset>

        {busy ? (
          <div
            className="flex flex-col gap-2 rounded border border-border bg-muted/40 p-3 text-xs"
            role="status"
            aria-live="polite"
            data-testid="database-export-progress"
          >
            <div className="flex items-center gap-2 text-foreground">
              <Loader2 size={13} className="animate-spin text-info" aria-hidden="true" />
              <span className="font-medium">
                {stage === "preparing"
                  ? "Preparing export…"
                  : stage === "exporting"
                    ? "Generating SQL script…"
                    : "Saving file…"}
              </span>
              <span className="ml-auto tabular-nums text-muted-foreground">{elapsed}s</span>
            </div>
            {stage === "exporting" ? (
              progress && progress.total > 0 ? (
                <div className="flex flex-col gap-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${Math.min(100, Math.round((progress.received / progress.total) * 100))}%` }}
                    />
                  </div>
                  <span className="text-muted-foreground">
                    {formatBytes(progress.received)} / {formatBytes(progress.total)}
                  </span>
                </div>
              ) : (
                <span className="text-muted-foreground">
                  {progress && progress.received > 0
                    ? `${formatBytes(progress.received)} written…`
                    : "Reading tables and writing rows… this can take a while for large databases."}
                </span>
              )
            ) : null}
            <span className="text-subtle-foreground">
              Exporting {target.database} · {mode === "schema" ? "schema only" : mode === "data" ? "data only" : "schema + data"}
            </span>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-destructive" data-testid="database-export-error">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy} data-testid="database-export-submit">
            {busy ? "Exporting…" : "Export SQL"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DatabaseRestoreDialogBody({ target }: { target: DatabaseScriptTarget }) {
  const close = useDatabaseScriptStore((state) => state.close);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<DatabaseImportPreview | null>(null);
  const [stage, setStage] = useState<"upload" | "confirm" | "done">("upload");
  const [inserted, setInserted] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function upload() {
    if (busyRef.current || !file) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await uploadDatabaseImport(target.connectionId, {
        database: target.database,
        file,
      });
      setPreview(result);
      setStage("confirm");
    } catch (cause) {
      setError(mutationErrorMessage(cause, "Validation failed."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function execute() {
    if (busyRef.current || !preview?.token) return;
    const { token } = preview;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await executeDatabaseImport(target.connectionId, token);
      setInserted(result.statements ?? 0);
      setStage("done");
    } catch (cause) {
      setError(mutationErrorMessage(cause, "Restore failed."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busyRef.current) close();
      }}
    >
      <DialogContent aria-labelledby="database-restore-title" data-testid="database-restore-dialog">
        <DialogHeader>
          <DialogTitle id="database-restore-title">
            Restore Database — {target.database}
          </DialogTitle>
          <DialogDescription>
            {stage === "done"
              ? "The restore was applied atomically."
              : "Imports a DataDeck SQL export into this empty database. Nothing is overwritten."}
          </DialogDescription>
        </DialogHeader>

        {stage === "upload" ? (
          <p className="rounded border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            The target database <span className="text-foreground">{target.database}</span> must
            be empty. To import into a brand-new database, first use
            <span className="text-foreground"> Create Database…</span> (Schema menu),
            then import here.
          </p>
        ) : null}

        {stage === "upload" ? (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-foreground">Artifact</span>
            <Input
              type="file"
              accept=".sql,text/plain"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              disabled={busy}
              data-testid="database-restore-file"
            />
            {file ? (
              <span className="text-xs text-muted-foreground">
                {file.name} · {file.size.toLocaleString()} bytes
              </span>
            ) : null}
          </label>
        ) : null}

        {stage === "confirm" && preview ? (
          <div className="flex flex-col gap-2 text-xs text-foreground" data-testid="database-restore-preview">
            <p className="text-muted-foreground">
              {preview.engine} · {preview.mode} · {preview.statements} statements
            </p>
            <ul className="flex flex-col gap-0.5">
              <li>
                <strong>{preview.tables}</strong> tables
              </li>
              <li>
                <strong>{preview.indexes}</strong> indexes
              </li>
              <li>
                <strong>{preview.foreign_keys}</strong> foreign keys
              </li>
            </ul>
            {preview.excluded && preview.excluded.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                Excluded: {preview.excluded.join(", ")}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Restore into an empty database.
            </p>
          </div>
        ) : null}

        {stage === "done" ? (
          <p className="text-xs text-foreground" data-testid="database-restore-done">
            Restored {inserted} statement{inserted === 1 ? "" : "s"} into{" "}
            {target.database}. The database was empty, so nothing was overwritten.
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-destructive" data-testid="database-restore-error">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          {stage === "confirm" ? (
            <Button
              variant="ghost"
              onClick={() => {
                setStage("upload");
                setPreview(null);
                setError(null);
              }}
              disabled={busy}
            >
              Back
            </Button>
          ) : null}
          <Button variant="ghost" onClick={close} disabled={busy} data-testid="database-restore-dismiss">
            {stage === "done" ? "Close" : "Cancel"}
          </Button>
          {stage === "upload" ? (
            <Button
              onClick={() => void upload()}
              disabled={busy || !file}
              data-testid="database-restore-upload"
            >
              {busy ? "Validating…" : "Validate & Preview"}
            </Button>
          ) : null}
          {stage === "confirm" ? (
            <Button onClick={() => void execute()} disabled={busy} data-testid="database-restore-execute">
              {busy ? "Restoring…" : "Restore"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
