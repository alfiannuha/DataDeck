"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";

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
import { applyStructure } from "@/lib/api/endpoints";
import { ApiClientError } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import { toast } from "@/store/useToastStore";
import { useCreateTableStore, type CreateTableTarget } from "@/store/useCreateTableStore";

interface ColumnRow {
  name: string;
  type: string;
  nullable: boolean;
  primary: boolean;
  default: string;
}

const BLANK: ColumnRow = { name: "", type: "text", nullable: true, primary: false, default: "" };

/**
 * Manual Create Table dialog (v0.9.2). Builds a CREATE TABLE via the existing
 * schema-change endpoint (operation "create_table") — no hand-written SQL. Works
 * for PostgreSQL, MySQL and SQLite; identifiers and defaults are quoted/validated
 * server-side. The first row that is checked "PK" becomes a single/composite
 * primary key.
 */
export function CreateTableDialog() {
  const target = useCreateTableStore((state) => state.target);
  if (!target) return null;
  return <CreateTableDialogBody target={target} />;
}

function CreateTableDialogBody({ target }: { target: CreateTableTarget }) {
  const close = useCreateTableStore((state) => state.close);
  const queryClient = useQueryClient();
  const [table, setTable] = useState("");
  const [rows, setRows] = useState<ColumnRow[]>([{ ...BLANK, name: "id", type: "bigint", nullable: false, primary: true }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function updateRow(index: number, patch: Partial<ColumnRow>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  async function submit() {
    setError(null);
    const name = table.trim();
    if (!name) {
      setError("Table name is required.");
      return;
    }
    const columns = rows.filter((r) => r.name.trim() !== "");
    if (columns.length === 0) {
      setError("Add at least one column.");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const primaryKey = columns.filter((c) => c.primary).map((c) => c.name.trim());
      await applyStructure(target.connectionId, {
        operation: "create_table",
        database: target.database ?? "",
        schema: target.schema ?? "",
        table: name,
        columns: columns.map((c) => ({
          name: c.name.trim(),
          type: c.type.trim(),
          nullable: c.nullable,
          default: c.default.trim() === "" ? undefined : c.default.trim(),
          is_expression: false,
        })),
        primary_key: primaryKey.length > 0 ? primaryKey : undefined,
      } as never);
      await queryClient.invalidateQueries({ queryKey: queryKeys.schemaRoot(target.connectionId) });
      toast.success(`Created table ${name}`);
      close();
    } catch (cause) {
      setError(
        cause instanceof ApiClientError ? cause.message : "Failed to create the table.",
      );
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent aria-labelledby="create-table-title" data-testid="create-table-dialog" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle id="create-table-title">Create Table</DialogTitle>
          <DialogDescription>
            {target.connectionName}
            {target.database ? ` / ${target.database}` : ""}
            {target.schema ? ` / ${target.schema}` : ""} · {target.engine}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1">
          <Label htmlFor="create-table-name">Table name</Label>
          <Input
            id="create-table-name"
            autoFocus
            value={table}
            placeholder="my_table"
            onChange={(e) => setTable(e.target.value)}
            data-testid="create-table-name"
            disabled={busy}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Columns</Label>
          <div className="flex flex-col gap-1.5">
            {rows.map((row, index) => (
              <div key={index} className="grid grid-cols-[1.5fr_1.3fr_auto_auto_1.3fr_auto] items-center gap-1.5" data-testid={`create-table-row-${index}`}>
                <Input
                  aria-label={`Column ${index + 1} name`}
                  placeholder="name"
                  value={row.name}
                  onChange={(e) => updateRow(index, { name: e.target.value })}
                  disabled={busy}
                />
                <Input
                  aria-label={`Column ${index + 1} type`}
                  placeholder="text"
                  value={row.type}
                  onChange={(e) => updateRow(index, { type: e.target.value })}
                  disabled={busy}
                  className="font-mono text-xs"
                />
                <label className="flex items-center gap-1 text-xs text-muted-foreground" title="Nullable">
                  <input
                    type="checkbox"
                    aria-label={`Column ${index + 1} nullable`}
                    checked={row.nullable}
                    onChange={(e) => updateRow(index, { nullable: e.target.checked })}
                    disabled={busy}
                  />
                  NULL
                </label>
                <label className="flex items-center gap-1 text-xs text-muted-foreground" title="Primary key">
                  <input
                    type="checkbox"
                    aria-label={`Column ${index + 1} primary key`}
                    checked={row.primary}
                    onChange={(e) => updateRow(index, { primary: e.target.checked })}
                    disabled={busy}
                  />
                  PK
                </label>
                <Input
                  aria-label={`Column ${index + 1} default`}
                  placeholder="default"
                  value={row.default}
                  onChange={(e) => updateRow(index, { default: e.target.value })}
                  disabled={busy}
                  className="text-xs"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove column ${index + 1}`}
                  onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev))}
                  disabled={busy || rows.length === 1}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRows((prev) => [...prev, { ...BLANK }])}
              disabled={busy}
              data-testid="create-table-add-column"
            >
              <Plus size={12} aria-hidden="true" />
              Add column
            </Button>
          </div>
        </div>

        {error ? (
          <p role="alert" className="text-xs text-destructive" data-testid="create-table-error">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy} data-testid="create-table-submit">
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                Creating…
              </>
            ) : (
              "Create Table"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
