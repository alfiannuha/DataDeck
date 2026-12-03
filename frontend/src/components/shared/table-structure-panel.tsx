"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { StructureChangeDialog, type StructureDialogSpec } from "@/components/shared/structure-change-dialog";
import { useTableStructure } from "@/hooks/use-table-structure";
import { useConnections } from "@/hooks/use-connections";
import { ApiClientError } from "@/lib/api-client";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";

/**
 * Table Structure tab surface (PRF-02/T13). The tab owns its explicit
 * connection/database/schema/table binding; this component only reads that
 * binding and never consults the Explorer's global selection. Constraint
 * definition text is rendered as plain text only — never HTML and never
 * executed.
 */
export function TableStructurePanel() {
  const tab = useWorkspaceStore((state) =>
    state.tabs.find(
      (candidate) =>
        candidate.id === state.activeTabId &&
        candidate.kind === "table-structure",
    ),
  );

  const target = {
    connectionId: tab?.connectionId ?? null,
    database: tab?.database ?? null,
    schema: tab?.kind === "table-structure" ? tab.schema : null,
    table: tab?.kind === "table-structure" ? tab.table : "",
  };
  const query = useTableStructure(target);
  const { data: connections } = useConnections();
  const driver = connections?.find((c) => c.id === target.connectionId)?.driver;
  const [dialog, setDialog] = useState<StructureDialogSpec | null>(null);

  if (tab?.kind !== "table-structure") return null;

  const qualified = tab.schema ? `${tab.schema}.${tab.table}` : tab.table;
  const data = query.data;
  const error = query.error;
  const isApiError = error instanceof ApiClientError;
  const showFirstLoad = query.isLoading && !data;
  const showError = query.isError && !data;

  function refresh() {
    void query.refetch();
  }

  return (
    <section
      aria-label="Table structure"
      data-testid="table-structure-panel"
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border bg-panel px-3">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="truncate font-medium text-foreground">{qualified}</span>
          <span aria-hidden="true" className="text-muted-foreground">
            ·
          </span>
          <span
            data-testid="table-structure-binding"
            className="truncate text-muted-foreground"
          >
            {tab.database ?? "default database"}
          </span>
          {data ? (
            <span className="truncate text-xs uppercase text-muted-foreground">
              {data.object_type}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {data?.structure_capabilities?.rename_table ? (
            <Button
              variant="ghost"
              size="sm"
              data-testid="structure-rename-table"
              onClick={() => setDialog({ kind: "rename_table", table: tab.table })}
            >
              Rename
            </Button>
          ) : null}
          {data?.structure_capabilities?.add_column ? (
            <Button
              variant="ghost"
              size="sm"
              data-testid="structure-add-column"
              onClick={() => setDialog({ kind: "add_column" })}
            >
              Add column
            </Button>
          ) : null}
          {data?.structure_capabilities?.create_index ? (
            <Button
              variant="ghost"
              size="sm"
              data-testid="structure-create-index"
              onClick={() => setDialog({ kind: "create_index" })}
            >
              Create index
            </Button>
          ) : null}
          {data?.structure_capabilities?.add_constraint ? (
            <Button
              variant="ghost"
              size="sm"
              data-testid="structure-add-constraint"
              onClick={() => setDialog({ kind: "add_constraint" })}
            >
              Add constraint
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            data-testid="table-structure-refresh"
            aria-label="Refresh table structure"
            onClick={refresh}
            disabled={query.isFetching || !data}
          >
            {query.isFetching ? (
              <Loader2 size={12} aria-hidden="true" className="animate-spin" />
            ) : (
              <RefreshCw size={12} aria-hidden="true" />
            )}
            Refresh
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto bg-result-surface p-3">
        {showError ? (
          <div
            role="alert"
            data-testid="table-structure-error"
            className="flex h-full min-h-40 flex-col items-center justify-center gap-2 p-6 text-center"
          >
            <p className="text-sm font-medium text-foreground">
              Unable to load table structure.
            </p>
            <p className="text-xs text-destructive">
              {isApiError
                ? `${error.message} (${error.code})`
                : "Unexpected error."}
            </p>
            <Button variant="outline" size="sm" onClick={refresh}>
              Retry
            </Button>
          </div>
        ) : showFirstLoad ? (
          <div
            role="status"
            data-testid="table-structure-loading"
            className="flex h-full min-h-40 items-center justify-center gap-2 text-xs text-muted-foreground"
          >
            <Loader2 size={14} aria-hidden="true" className="animate-spin" />
            Loading table structure…
          </div>
        ) : data ? (
          <div className="flex flex-col gap-4">
            <StructureSection title="Columns">
              <StructureTable
                testId="table-structure-columns"
                headers={["Name", "Type", "Nullable", "Default", "Insert", "Update", "Actions"]}
                rows={data.columns ?? []}
                empty="No columns."
                renderRow={(column) => (
                  <>
                    <Cell>
                      {column.primary_key ? (
                        <span className="mr-1 rounded bg-primary/10 px-1 text-[9px] font-semibold uppercase text-primary">
                          PK
                        </span>
                      ) : null}
                      {column.name}
                    </Cell>
                    <Cell>
                      {column.normalized_type || column.database_type}
                    </Cell>
                    <Cell><FlagCell value={column.nullable} /></Cell>
                    <Cell className="font-mono">{column.default ?? "—"}</Cell>
                    <Cell><FlagCell value={column.insertable} /></Cell>
                    <Cell><FlagCell value={column.updatable} /></Cell>
                    <Cell>
                      <div className="flex gap-1">
                        {data.structure_capabilities?.alter_column ? (
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid={`structure-alter-column-${column.name}`}
                            onClick={() => setDialog({ kind: "alter_column", column })}
                          >
                            Alter
                          </Button>
                        ) : null}
                        {data.structure_capabilities?.drop_column ? (
                          <Button
                            variant="outline-destructive"
                            size="sm"
                            data-testid={`structure-drop-column-${column.name}`}
                            onClick={() =>
                              setDialog({ kind: "drop_column", column: column.name ?? "" })
                            }
                          >
                            Drop
                          </Button>
                        ) : null}
                      </div>
                    </Cell>
                  </>
                )}
              />
            </StructureSection>

            <StructureSection title="Primary key">
              {data.primary_key && (data.primary_key.columns ?? []).length > 0 ? (
                <p data-testid="table-structure-pk" className="text-xs text-foreground">
                  {data.primary_key.name ? `${data.primary_key.name}: ` : ""}
                  {(data.primary_key.columns ?? []).join(", ")}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground" data-testid="table-structure-pk-empty">
                  No primary key.
                </p>
              )}
            </StructureSection>

            <StructureSection title="Indexes">
              <StructureTable
                testId="table-structure-indexes"
                headers={["Name", "Unique", "Primary", "Method", "Partial", "Columns", "Actions"]}
                rows={data.indexes ?? []}
                empty="No indexes."
                renderRow={(index) => (
                  <>
                    <Cell>{index.name}</Cell>
                    <Cell><FlagCell value={index.unique} /></Cell>
                    <Cell><FlagCell value={index.primary} /></Cell>
                    <Cell>{index.method || "—"}</Cell>
                    <Cell><FlagCell value={index.partial} /></Cell>
                    <Cell>
                      {(index.columns ?? []).map((column, i) => (
                        <span key={i} className="mr-1 inline-block rounded bg-muted px-1 font-mono text-xs">
                          {column === "" ? "(expression)" : column}
                        </span>
                      ))}
                    </Cell>
                    <Cell>
                      {data.structure_capabilities?.drop_index && !index.primary ? (
                        <Button
                          variant="outline-destructive"
                          size="sm"
                            data-testid={`structure-drop-index-${index.name}`}
                          onClick={() => setDialog({ kind: "drop_index", index: index.name ?? "" })}
                        >
                          Drop
                        </Button>
                      ) : null}
                    </Cell>
                  </>
                )}
              />
            </StructureSection>

            <StructureSection title="Constraints">
              <StructureTable
                testId="table-structure-constraints"
                headers={["Name", "Type", "Columns", "Definition", "Actions"]}
                rows={data.constraints ?? []}
                empty="No constraints."
                renderRow={(constraint) => (
                  <>
                    <Cell>{constraint.name}</Cell>
                    <Cell>{constraint.type}</Cell>
                    <Cell>{(constraint.columns ?? []).join(", ")}</Cell>
                    <Cell className="font-mono">{constraint.definition || "—"}</Cell>
                    <Cell>
                      {data.structure_capabilities?.drop_constraint ? (
                        <Button
                          variant="outline-destructive"
                          size="sm"
                            data-testid={`structure-drop-constraint-${constraint.name}`}
                          onClick={() =>
                            setDialog({
                              kind: "drop_constraint",
                              name: constraint.name ?? "",
                              type: constraint.type ?? "",
                            })
                          }
                        >
                          Drop
                        </Button>
                      ) : null}
                    </Cell>
                  </>
                )}
              />
            </StructureSection>

            <StructureSection title="Foreign keys">
              <StructureTable
                testId="table-structure-foreign-keys"
                headers={["Name", "Columns", "References", "On update", "On delete", "Actions"]}
                rows={data.foreign_keys ?? []}
                empty="No foreign keys."
                renderRow={(fk) => (
                  <>
                    <Cell>{fk.name}</Cell>
                    <Cell>{(fk.columns ?? []).join(", ")}</Cell>
                    <Cell>
                      {[fk.referenced_schema, fk.referenced_table]
                        .filter(Boolean)
                        .join(".")}
                      ({(fk.referenced_columns ?? []).join(", ")})
                    </Cell>
                    <Cell>{fk.on_update || "—"}</Cell>
                    <Cell>{fk.on_delete || "—"}</Cell>
                    <Cell>
                      {data.structure_capabilities?.drop_constraint ? (
                        <Button
                          variant="outline-destructive"
                          size="sm"
                            data-testid={`structure-drop-fk-${fk.name}`}
                          onClick={() =>
                            setDialog({
                              kind: "drop_constraint",
                              name: fk.name ?? "",
                              type: "FOREIGN KEY",
                            })
                          }
                        >
                          Drop
                        </Button>
                      ) : null}
                    </Cell>
                  </>
                )}
              />
            </StructureSection>
          </div>
        ) : null}
      </div>

      <StructureChangeDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        target={target}
        spec={dialog}
        capabilities={data?.structure_capabilities}
        driver={driver ?? undefined}
        onApplied={refresh}
      />
    </section>
  );
}

function StructureSection({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="rounded border border-border bg-background">
      <h2 className="border-b border-border px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <div className="p-3">{children}</div>
    </section>
  );
}

function StructureTable<T>({
  testId,
  headers,
  rows,
  empty,
  renderRow,
}: {
  testId: string;
  headers: string[];
  rows: T[];
  empty: string;
  renderRow: (row: T) => React.ReactNode;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-xs text-muted-foreground" data-testid={`${testId}-empty`}>
        {empty}
      </p>
    );
  }
  return (
    <table
      data-testid={testId}
      className="w-full border-collapse text-xs"
      aria-label="Structure table"
    >
      <thead>
        <tr>
          {headers.map((header) => (
            <th
              key={header}
              scope="col"
              className="border-b border-border px-2 py-1 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground"
            >
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index} className="align-top">
            {renderRow(row)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Cell({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <td className={`px-2 py-1 text-foreground ${className ?? ""}`}>{children}</td>;
}

/** Boolean structure flag with a semantic dot + text (not color-only). */
function FlagCell({ value }: { value?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${value ? "bg-success" : "bg-border-strong"}`}
      />
      <span className={value ? "text-foreground" : "text-muted-foreground"}>
        {value ? "yes" : "no"}
      </span>
    </span>
  );
}