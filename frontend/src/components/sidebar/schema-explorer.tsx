"use client";

import { MoreHorizontal, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConnections } from "@/hooks/use-connections";
import { useDatabases } from "@/hooks/use-databases";
import { useOnline } from "@/hooks/use-online";
import { useSchema } from "@/hooks/use-schema";
import { useRunQuery } from "@/hooks/use-run-query";
import { ApiClientError } from "@/lib/api-client";
import { buildCopyDdlQuery, buildCountRows, buildSelectTop100, extractDdl, identifierQuoteFor, qualifyTable, supportsCopyDdl } from "@/lib/sql/identifiers";
import { executeQuery, reconnectConnection } from "@/lib/api/endpoints";
import { copyText } from "@/lib/clipboard";
import { queryKeys } from "@/lib/query-keys";
import { useQueryClient } from "@tanstack/react-query";
import { useConnectionStore } from "@/store/useConnectionStore";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCreateDatabaseStore } from "@/store/useCreateDatabaseStore";
import { useCreateTableStore } from "@/store/useCreateTableStore";
import { canCreateDatabase } from "@/lib/database-actions";
import { useDatabaseScriptStore } from "@/store/useDatabaseScriptStore";
import { useDeleteDatabaseStore } from "@/store/useDeleteDatabaseStore";
import { useExportStore } from "@/store/useExportStore";
import { useImportStore } from "@/store/useImportStore";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";

import { DatabaseMenu, type DatabaseMenuHandler } from "./database-menu";
import { DatabaseChildren, SchemaTree, TreeRow, type TableMenuHandler } from "./schema-tree";
import { StructureChangeDialog } from "@/components/shared/structure-change-dialog";
import { DeleteTableDialog, type DeleteTableTarget } from "@/components/shared/delete-table-dialog";

/** A table action that also carries the database it belongs to (PRF-01). */
type DatabaseTableAction = (schema: string, table: string, database: string) => void;

/**
 * Schema explorer container. Two modes:
 *
 * - Server-level PostgreSQL profile (PRF-01): lists databases from the real
 *   discovery endpoint, then lazily loads each database's schema tree only when
 *   the database node is expanded. Metadata is keyed by connection + database.
 * - MySQL/SQLite (and legacy PostgreSQL profiles): the original single-database
 *   tree, fetched once for the connection.
 */
export function SchemaExplorer({
  connectionId,
}: {
  connectionId: string | null;
}) {
  const queryClient = useQueryClient();
  const insertQuerySql = useWorkspaceStore((state) => state.insertQuerySql);
  const openTableData = useWorkspaceStore((state) => state.openTableData);
  const openTableStructure = useWorkspaceStore(
    (state) => state.openTableStructure,
  );
  const openQueryForTable = useWorkspaceStore(
    (state) => state.openQueryForTable,
  );
  const openQuery = useWorkspaceStore((state) => state.openQuery);
  const setActiveDatabase = useConnectionStore(
    (state) => state.setActiveDatabase,
  );
  const { data: connections } = useConnections();
  const online = useOnline();
  const connection = connections?.find((candidate) => candidate.id === connectionId);
  const driver = connection?.driver ?? null;
  const [search, setSearch] = useState("");
  // Rename-table dialog target (PRF-04/Phase 2). Captured at menu-open time.
  const [renameTarget, setRenameTarget] = useState<{
    schema: string;
    table: string;
    database: string;
  } | null>(null);
  // Delete-table dialog target (PRF-05/E). Captured at menu-open time.
  const [deleteTableTarget, setDeleteTableTarget] = useState<DeleteTableTarget | null>(null);
  // A PostgreSQL profile with no default database is a server-level connection
  // (PRF-01): it uses database discovery. A PostgreSQL profile that carries a
  // database_name keeps the legacy single-database tree (backward compatible).
  const serverLevel =
    (driver === "postgres" || driver === "sqlserver") && !connection?.database_name;
  const identifierQuote = identifierQuoteFor(driver);
  const { run: runQuery } = useRunQuery();

  function quoteIdent(name: string): string {
    return (
      identifierQuote +
      name.split(identifierQuote).join(identifierQuote + identifierQuote) +
      identifierQuote
    );
  }

  // PRF-05/K: open a query tab bound to the target DB and execute it. Deferred
  // so the editor's active-tab reset effect settles before execution.
  function openAndRunQuery(sql: string, databaseName: string) {
    if (!connectionId) return;
    openQueryForTable(connectionId, bindDatabase(databaseName), sql);
    window.setTimeout(() => {
      const state = useWorkspaceStore.getState();
      const tabId = state.activeTabId ?? undefined;
      const tab = state.tabs.find((candidate) => candidate.id === tabId);
      const db = tab?.kind === "query" ? tab.database : bindDatabase(databaseName);
      void runQuery(sql, connectionId, tabId, db);
    }, 0);
  }

  // Legacy/MySQL/SQLite connections use the original single-database query.
  const query = useSchema(connectionId, null, {
    enabled: Boolean(connectionId) && !serverLevel,
  });

  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlight = useRef(false);

  function namespaceFor(schema: string, database: string): string {
    // MySQL addresses tables by database; PostgreSQL/SQLite/SQL Server use the
    // schema namespace (SQL Server defaults to "dbo" from introspection).
    return driver === "mysql" ? database : schema;
  }

  // Bind the tab to the database the action came from. Server-level PostgreSQL
  // binds the explicit database; legacy PostgreSQL binds the profile default;
  // MySQL/SQLite leave it null so the backend uses the profile database.
  function bindDatabase(database: string): string | null {
    if (driver !== "postgres" && driver !== "sqlserver") return null;
    return database || connection?.database_name || null;
  }

  function showNotice(kind: "success" | "error", text: string) {
    setNotice({ kind, text });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2500);
  }

  // The database a header-level Import/Export applies to: the explorer's current
  // selection, else the profile's fixed database. Returns null when neither is
  // set (server-level connection with no database chosen).
  function activeDatabaseForImport(): string | null {
    if (!connectionId) return null;
    const selected = useConnectionStore.getState().activeDatabaseByConnection[connectionId];
    return selected || connection?.database_name || null;
  }

  // Default schema for a new table: PostgreSQL/SQL Server use "public"/"dbo",
  // MySQL/SQLite have no schema level (empty).
  function schemaForCreation(): string | null {
    if (driver === "postgres") return "public";
    if (driver === "sqlserver") return "dbo";
    return null;
  }

  const handleCountRows: DatabaseTableAction = (schema, table, database) =>
    insertQuerySql(
      buildCountRows(namespaceFor(schema, connection?.database_name ?? ""), table, identifierQuote),
      connectionId,
      bindDatabase(database),
    );

  // Double-click a table opens a Table Data tab bound to the explicit target.
  // A server-level PostgreSQL profile without a resolved database never falls
  // back to a bootstrap database — the open is refused with feedback instead.
  const handleOpenTableData: DatabaseTableAction = (schema, table, database) => {
    if (!connectionId) return;
    if (driver === "postgres" || driver === "sqlserver") {
      const target = bindDatabase(database);
      if (!target) {
        showNotice("error", "Select a database before opening table data.");
        return;
      }
      openTableData(connectionId, target, schema || null, table);
      return;
    }
    openTableData(connectionId, null, schema || null, table);
  };

  const handleCopyDdl: DatabaseTableAction | undefined = supportsCopyDdl(driver)
    ? (schema, table) => {
        const ddlQuery = buildCopyDdlQuery(
          driver,
          namespaceFor(schema, connection?.database_name ?? ""),
          table,
        );
        if (!ddlQuery || !connectionId) return;
        void executeQuery({
          connection_id: connectionId,
          sql: ddlQuery.sql,
          timeout_seconds: 30,
        })
          .then(async (result) => {
            const ddl = extractDdl(result.rows, ddlQuery.ddlColumnIndex);
            if (!ddl) {
              showNotice("error", "No DDL returned for this object.");
              return;
            }
            const copied = await copyText(ddl);
            showNotice(copied ? "success" : "error", copied ? "DDL copied" : "Copy failed");
            void queryClient.invalidateQueries({ queryKey: queryKeys.queryHistoryRoot });
          })
          .catch((error) => {
            showNotice(
              "error",
              error instanceof ApiClientError ? error.message : "DDL retrieval failed",
            );
          });
      }
    : undefined;

  // Re-fetch explorer metadata only — never tabs, never the databases list.
  // Table-level Refresh must not retarget any open tab (T12 §10).
  function refreshMetadata() {
    if (serverLevel) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.schemaRoot(connectionId ?? ""),
      });
      return;
    }
    void query.refetch();
  }

  // Tracks in-flight database reconnects by "<connectionId>/<database>" so a
  // repeated click cannot start a second reconnect for the same target (no
  // reconnect storm). Server-side reconnect is itself serialized per target.
  const reconnecting = useRef<Set<string>>(new Set());

  // Database context menu (PRF-02/T16). Every action receives the database
  // captured when the menu opened; never the Explorer selection or active tab.
  const handleDatabaseMenu: DatabaseMenuHandler = (action, database) => {
    if (!connectionId) return;
    switch (action) {
      case "new-query":
        // A fresh, empty Query tab bound to this database; never executed and
        // never merged into an existing (possibly dirty) tab.
        openQuery(connectionId, bindDatabase(database));
        return;
      case "refresh": {
        // Metadata refresh only: reload this database's schema/object discovery.
        // It never reconnects, never reloads tab data, and never rebinds a tab.
        void queryClient.invalidateQueries({
          queryKey: queryKeys.schema(connectionId, database),
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.databases(connectionId),
        });
        return;
      }
      case "reconnect":
        void reconnectDatabase(database);
        return;
      case "copy-name":
        void copyText(database).then((copied) =>
          showNotice(
            copied ? "success" : "error",
            copied ? "Database name copied" : "Copy failed",
          ),
        );
        return;
      case "create-table":
        useCreateTableStore.getState().open({
          connectionId: connectionId ?? "",
          connectionName: connection?.name ?? "connection",
          database,
          schema: schemaForCreation(),
          engine: driver ?? "",
        });
        return;
      case "export-sql":
        // Explicit database target captured at menu-open time (T17). Never the
        // Explorer selection or the active tab.
        useDatabaseScriptStore.getState().open("export", {
          connectionId,
          database,
          engine: driver ?? "",
        });
        return;
      case "import-sql":
        useDatabaseScriptStore.getState().open("import", {
          connectionId,
          database,
          engine: driver ?? "",
        });
        return;
      case "delete-database":
        // Destructive; opens a dedicated confirmation dialog. The target is the
        // captured database, never the Explorer selection or active tab.
        useDeleteDatabaseStore.getState().open({
          connectionId,
          connectionName: connection?.name,
          database,
          engine: driver ?? "",
        });
        return;
    }
  };

  async function reconnectDatabase(database: string) {
    if (!connectionId) return;
    const key = `${connectionId}/${database}`;
    if (reconnecting.current.has(key)) return;
    reconnecting.current.add(key);
    showNotice("success", `Reconnecting ${database}…`);
    try {
      // Success is reported only after the backend has opened and health-checked
      // the replacement pool. No query is executed and no tab is rebound.
      await reconnectConnection(connectionId, bindDatabase(database));
      await queryClient.invalidateQueries({
        queryKey: queryKeys.schema(connectionId, database),
      });
      showNotice("success", `Reconnected ${database}`);
    } catch (error) {
      showNotice(
        "error",
        error instanceof ApiClientError
          ? `${error.message} (${error.code})`
          : "Reconnect failed",
      );
    } finally {
      reconnecting.current.delete(key);
    }
  }

  // Table context menu (PRF-02/T12). Every action receives the exact target
  // captured when the menu opened (connectionId/database/schema/table); the
  // target is never resolved from the Explorer selection or the active tab.
  // Import (T15) opens the import dialog for that captured target.
  const handleTableMenu: TableMenuHandler = (
    action,
    schema,
    table,
    database,
    objectType,
    primaryKey,
  ) => {
    if (!connectionId) return;
    switch (action) {
      case "view-data":
        handleOpenTableData(schema, table, database);
        return;
      case "view-first-100": {
        openAndRunQuery(
          buildSelectTop100(
            namespaceFor(schema, connection?.database_name ?? ""),
            table,
            100,
            identifierQuote,
          ),
          database,
        );
        return;
      }
      case "view-last-100": {
        const namespace = namespaceFor(schema, connection?.database_name ?? "");
        if (!primaryKey || primaryKey.length === 0) {
          showNotice(
            "error",
            "No primary key — cannot determine the last 100 rows; showing the first 100 instead.",
          );
          openAndRunQuery(
            buildSelectTop100(namespace, table, 100, identifierQuote),
            database,
          );
          return;
        }
        const qualified = qualifyTable(namespace, table, identifierQuote);
        const order = primaryKey.map(quoteIdent).join(", ");
        const lastSql =
          identifierQuote === "["
            ? `SELECT TOP 100 * FROM ${qualified} ORDER BY ${order} DESC;`
            : `SELECT * FROM ${qualified} ORDER BY ${order} DESC LIMIT 100;`;
        openAndRunQuery(lastSql, database);
        return;
      }
      case "new-query":
        // A fresh Query tab with a quoted SELECT; never auto-executed and never
        // merged into an existing tab (so dirty SQL is never overwritten).
        openQueryForTable(
          connectionId,
          bindDatabase(database),
          buildSelectTop100(
            namespaceFor(schema, connection?.database_name ?? ""),
            table,
            100,
            identifierQuote,
          ),
        );
        return;
      case "structure":
        openTableStructure(
          connectionId,
          bindDatabase(database),
          schema || null,
          table,
        );
        return;
      case "rename-table":
        setRenameTarget({ schema: schema || "", table, database });
        return;
      case "delete-table":
        setDeleteTableTarget({
          connectionId,
          connectionName: connection?.name,
          database,
          schema: schema || "",
          table,
        });
        return;
      case "refresh":
        refreshMetadata();
        return;
      case "copy-name":
        void copyText(table).then((copied) =>
          showNotice(
            copied ? "success" : "error",
            copied ? "Table name copied" : "Copy failed",
          ),
        );
        return;
      case "copy-qualified":
        void copyText(
          qualifyTable(
            namespaceFor(schema, connection?.database_name ?? ""),
            table,
            identifierQuote,
          ),
        ).then((copied) =>
          showNotice(
            copied ? "success" : "error",
            copied ? "Qualified name copied" : "Copy failed",
          ),
        );
        return;
      case "export":
        // Explicit target captured at menu-open time (α/β): never the active
        // tab or Explorer selection.
        useExportStore.getState().open({
          connectionId,
          database: bindDatabase(database),
          schema: schema || null,
          table,
          objectType,
        });
        return;
      case "import":
        // Explicit target captured at menu-open time (α/β): never the active
        // tab or Explorer selection.
        useImportStore.getState().open({
          connectionId,
          database: bindDatabase(database),
          schema: schema || null,
          table,
          objectType,
        });
        return;
    }
  };

  // PRF-05/A: reload the explorer's metadata for the active connection.
  // Root cause of the old bug: for server-level connections this only
  // invalidated the database list, leaving already-loaded schema subtrees stale.
  // Now it invalidates every schema query (all databases) + the database list,
  // guards against duplicate requests, and reports success/failure.
  async function refresh() {
    if (!connectionId || refreshInFlight.current) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      if (serverLevel) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.schemaRoot(connectionId) }),
          queryClient.invalidateQueries({ queryKey: queryKeys.databases(connectionId) }),
        ]);
        showNotice("success", "Schema refreshed");
      } else {
        const result = await query.refetch();
        if (result.isError) {
          showNotice(
            "error",
            result.error instanceof ApiClientError
              ? result.error.message
              : "Schema refresh failed",
          );
        } else {
          showNotice("success", "Schema refreshed");
        }
      }
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
          Schema
        </span>
        <div className="flex items-center gap-2">
          {notice && (
            <span
              role={notice.kind === "error" ? "alert" : "status"}
              className={notice.kind === "error" ? "text-xs text-destructive" : "text-xs text-success"}
            >
              {notice.text}
            </span>
          )}
          {connectionId && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh schema"
              data-testid="refresh-schema"
              onClick={() => void refresh()}
              disabled={refreshing || (!serverLevel && query.isFetching)}
            >
              <RefreshCw
                size={13}
                aria-hidden="true"
                className={refreshing ? "animate-spin" : undefined}
              />
            </Button>
          )}
          {connectionId && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Database actions"
                  title="Create database, import SQL"
                  data-testid="schema-actions"
                >
                  <MoreHorizontal size={14} aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  data-testid="schema-create-table"
                  onSelect={() => {
                    const db = activeDatabaseForImport();
                    if (!db) {
                      showNotice("error", "Select a database first, then Create Table.");
                      return;
                    }
                    useCreateTableStore.getState().open({
                      connectionId: connectionId ?? "",
                      connectionName: connection?.name ?? "connection",
                      database: db,
                      schema: schemaForCreation(),
                      engine: driver ?? "",
                    });
                  }}
                >
                  Create Table…
                </DropdownMenuItem>
                {canCreateDatabase(driver ?? undefined) && (
                  <DropdownMenuItem
                    data-testid="schema-create-database"
                    onSelect={() =>
                      useCreateDatabaseStore.getState().open({
                        connectionId: connectionId ?? "",
                        connectionName: connection?.name ?? "connection",
                        engine: driver ?? "",
                      })
                    }
                  >
                    Create Database…
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  data-testid="schema-import-sql"
                  onSelect={() => {
                    const db = activeDatabaseForImport();
                    if (!db) {
                      showNotice("error", "Select a database first, then Import SQL.");
                      return;
                    }
                    useDatabaseScriptStore.getState().open("import", {
                      connectionId: connectionId ?? "",
                      database: db,
                      engine: driver ?? "",
                    });
                  }}
                >
                  Import SQL (Restore)…
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-testid="schema-export-sql"
                  onSelect={() => {
                    const db = activeDatabaseForImport();
                    if (!db) {
                      showNotice("error", "Select a database first, then Export SQL.");
                      return;
                    }
                    useDatabaseScriptStore.getState().open("export", {
                      connectionId: connectionId ?? "",
                      database: db,
                      engine: driver ?? "",
                    });
                  }}
                >
                  Export SQL…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {connectionId ? (
        <div className="px-2 pb-1">
          <Input
            aria-label="Search tables and databases"
            placeholder="Search tables/databases…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="schema-search"
            className="h-7 text-xs"
          />
        </div>
      ) : null}

      <div className="px-2 pb-2">
        {!connectionId ? (
          <p className="px-1 text-xs text-muted-foreground">
            Select a connection to browse its schema.
          </p>
        ) : serverLevel ? (
          <DatabaseExplorer
            connectionId={connectionId}
            engine={driver ?? undefined}
            filter={search}
            onSelectDatabase={setActiveDatabase}
            onCountRows={handleCountRows}
            onCopyDdl={handleCopyDdl}
            onOpenTableData={handleOpenTableData}
            onTableMenu={handleTableMenu}
            onDatabaseMenu={handleDatabaseMenu}
          />
        ) : query.isLoading ? (
          <p className="px-1 text-xs text-muted-foreground">Loading schema…</p>
        ) : query.isError ? (
          <div role="alert" className="flex flex-col gap-2 px-1">
            <p className="text-xs text-destructive">
              {query.error instanceof ApiClientError
                ? `${query.error.message} (${query.error.code})`
                : "Could not load schema."}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
              Retry
            </Button>
          </div>
        ) : hasIntrospectableTables(query.data) ? (
          <SchemaTree
            key={connectionId}
            databases={query.data ?? []}
            connectionId={connectionId}
            engine={driver ?? undefined}
            filter={search}
            onCountRows={(schema, table) => handleCountRows(schema, table, "")}
            onOpenTableData={(schema, table, database) =>
              handleOpenTableData(schema, table, database)
            }
            onTableMenu={handleTableMenu}
            onDatabaseMenu={handleDatabaseMenu}
            onCopyDdl={
              handleCopyDdl
                ? (schema, table) => handleCopyDdl(schema, table, "")
                : undefined
            }
          />
        ) : (
          <p className="px-1 text-xs text-muted-foreground">No schema objects found.</p>
        )}
        {!online && serverLevel && (
          <p className="px-1 pt-1 text-xs text-warning">
            Offline: database discovery is unavailable.
          </p>
        )}
      </div>

      {connectionId ? (
        <StructureChangeDialog
          open={renameTarget !== null}
          onOpenChange={(open) => {
            if (!open) setRenameTarget(null);
          }}
          target={{
            connectionId,
            database: renameTarget ? bindDatabase(renameTarget.database) : null,
            schema: renameTarget?.schema || null,
            table: renameTarget?.table ?? "",
          }}
          spec={
            renameTarget ? { kind: "rename_table", table: renameTarget.table } : null
          }
          capabilities={{ rename_table: true }}
          onApplied={() => {
            setRenameTarget(null);
            refreshMetadata();
          }}
        />
      ) : null}

      {deleteTableTarget ? (
        <DeleteTableDialog
          target={deleteTableTarget}
          onClose={() => {
            setDeleteTableTarget(null);
            refreshMetadata();
          }}
        />
      ) : null}
    </div>
  );
}

/** Number of database nodes rendered before a "show more" control. */
export const DATABASE_BATCH_SIZE = 50;

/** Lists databases for a server-level connection (PRF-01) with lazy expansion. */
function DatabaseExplorer({
  connectionId,
  engine,
  filter = "",
  onSelectDatabase,
  onCountRows,
  onCopyDdl,
  onOpenTableData,
  onTableMenu,
  onDatabaseMenu,
}: {
  connectionId: string;
  engine?: string;
  filter?: string;
  onSelectDatabase: (connectionId: string, database: string | null) => void;
  onCountRows?: DatabaseTableAction;
  onCopyDdl?: DatabaseTableAction;
  onOpenTableData?: DatabaseTableAction;
  onTableMenu?: TableMenuHandler;
  onDatabaseMenu?: DatabaseMenuHandler;
}) {
  const databases = useDatabases(connectionId, true);
  const activeDatabase = useConnectionStore(
    (state) => state.activeDatabaseByConnection[connectionId] ?? null,
  );
  const [visible, setVisible] = useState(DATABASE_BATCH_SIZE);

  if (databases.isLoading) {
    return <p className="px-1 text-xs text-muted-foreground">Loading databases…</p>;
  }
  if (databases.isError) {
    return (
      <div role="alert" className="flex flex-col gap-2 px-1">
        <p className="text-xs text-destructive">
          {databases.error instanceof ApiClientError
            ? `${databases.error.message} (${databases.error.code})`
            : "Could not list databases."}
        </p>
        <Button variant="outline" size="sm" onClick={() => void databases.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  const list = databases.data ?? [];
  if (list.length === 0) {
    return <p className="px-1 text-xs text-muted-foreground">No databases found.</p>;
  }

  const needle = filter.trim().toLowerCase();
  const filtered = needle
    ? list.filter((d) => (d.name ?? "").toLowerCase().includes(needle))
    : list;
  if (filtered.length === 0) {
    return <p className="px-1 text-xs text-muted-foreground">No databases match “{filter}”.</p>;
  }
  const shown = filtered.slice(0, visible);
  const remaining = filtered.length - shown.length;
  return (
    <ul aria-label="Databases" className="flex flex-col gap-0.5 py-1">
      {shown.map((database) => (
        <LazyDatabaseNode
          key={database.name}
          connectionId={connectionId}
          database={database.name ?? ""}
          engine={engine}
          selected={activeDatabase === database.name}
          onSelect={onSelectDatabase}
          onRefreshDatabases={() => void databases.refetch()}
          onCountRows={onCountRows}
          onCopyDdl={onCopyDdl}
          onOpenTableData={onOpenTableData}
          onTableMenu={onTableMenu}
          onDatabaseMenu={onDatabaseMenu}
        />
      ))}
      {remaining > 0 && (
        <li>
          <div className="px-1 py-0.5">
            <button
              type="button"
              onClick={() => setVisible((value) => value + DATABASE_BATCH_SIZE)}
              className="rounded px-1 text-xs text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
            >
              Show {Math.min(DATABASE_BATCH_SIZE, remaining)} more ({remaining} remaining)
            </button>
          </div>
        </li>
      )}
    </ul>
  );
}

/**
 * One database node. Schemas are fetched only when the node is expanded
 * (`enabled: open`), so opening a connection never introspects every database.
 * A failing database shows a localized error and does not affect siblings.
 */
function LazyDatabaseNode({
  connectionId,
  database,
  engine,
  selected,
  onSelect,
  onRefreshDatabases,
  onCountRows,
  onCopyDdl,
  onOpenTableData,
  onTableMenu,
  onDatabaseMenu,
}: {
  connectionId: string;
  database: string;
  engine?: string;
  selected: boolean;
  onSelect: (connectionId: string, database: string | null) => void;
  onRefreshDatabases: () => void;
  onCountRows?: DatabaseTableAction;
  onCopyDdl?: DatabaseTableAction;
  onOpenTableData?: DatabaseTableAction;
  onTableMenu?: TableMenuHandler;
  onDatabaseMenu?: DatabaseMenuHandler;
}) {
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const schema = useSchema(connectionId, database, { enabled: open });
  const tree = schema.data?.[0];

  function toggle() {
    setOpen((value) => {
      const next = !value;
      // Selecting (opening) a database only changes the EXPLORER selection; it
      // never rebinds an existing query tab (PRF-01/T09).
      if (next) onSelect(connectionId, database);
      return next;
    });
  }

  function openMenu(event: { preventDefault: () => void }) {
    event.preventDefault();
    setMenuOpen(true);
  }

  return (
    <li>
      <TreeRow
        depth={0}
        label={database}
        secondary={open && schema.isSuccess ? undefined : "database"}
        expandable
        open={open}
        selected={selected}
        onToggle={toggle}
        onContextMenu={onDatabaseMenu ? openMenu : undefined}
        onKeyDown={
          onDatabaseMenu
            ? (event) => {
                if (
                  event.key === "ContextMenu" ||
                  (event.key === "F10" && event.shiftKey)
                ) {
                  openMenu(event);
                }
              }
            : undefined
        }
        actions={
          onDatabaseMenu ? (
            <DatabaseMenu
              database={database}
              engine={engine}
              open={menuOpen}
              onOpenChange={setMenuOpen}
              onAction={(action) => onDatabaseMenu(action, database)}
            />
          ) : undefined
        }
      />
      {open &&
        (schema.isLoading ? (
          <p className="px-1 py-0.5 text-xs text-muted-foreground">
            Loading schemas…
          </p>
        ) : schema.isError ? (
          <div role="alert" className="flex flex-col gap-1 px-1 py-0.5">
            <p className="text-xs text-destructive">
              {schema.error instanceof ApiClientError
                ? `${schema.error.message} (${schema.error.code})`
                : "Could not load this database."}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void schema.refetch()}
                className="rounded px-1 text-xs text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
              >
                Retry
              </button>
              {(schema.error instanceof ApiClientError &&
                ["DATABASE_NOT_FOUND", "CONNECTION_ERROR", "BOOTSTRAP_DATABASE_UNAVAILABLE"].includes(
                  schema.error.code,
                )) && (
                <button
                  type="button"
                  onClick={onRefreshDatabases}
                  className="rounded px-1 text-xs text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
                >
                  Refresh databases
                </button>
              )}
            </div>
          </div>
        ) : (
          <DatabaseChildren
            schemas={tree?.schemas ?? []}
            tables={tree?.tables ?? []}
            depth={0}
            onCountRows={
              onCountRows
                ? (schema, table) => onCountRows(schema, table, database)
                : undefined
            }
            onCopyDdl={
              onCopyDdl
                ? (schema, table) => onCopyDdl(schema, table, database)
                : undefined
            }
            onOpenTableData={
              onOpenTableData
                ? (schema, table) =>
                    onOpenTableData(schema, table, database)
                : undefined
            }
            onTableMenu={
              onTableMenu
                ? (action, schema, table, objectType, primaryKey) =>
                    onTableMenu(action, schema, table, database, objectType, primaryKey)
                : undefined
            }
          />
        ))}
    </li>
  );
}

function hasIntrospectableTables(
  databases:
    | { schemas?: { tables?: unknown[] }[]; tables?: unknown[] }[]
    | undefined,
): boolean {
  if (!databases) return false;
  return databases.some(
    (database) =>
      (database.tables ?? []).length > 0 ||
      (database.schemas ?? []).some((schema) => (schema.tables ?? []).length > 0),
  );
}
