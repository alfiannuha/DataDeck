# Changelog

All notable changes to DataDeck are documented here. This project follows
[Semantic Versioning](https://semver.org/).

## [0.9.2] — 2026-12-08

### Added
- **Create Table (manual UI).** The Schema **⋯** menu and the database context
  menu now offer **Create Table…**: a dialog to define a table by name and
  columns (name, type, nullable, primary key, default) without writing SQL. It
  emits a validated `CREATE TABLE` through the existing schema-change endpoint
  for PostgreSQL, MySQL and SQLite.
- **Search tables & databases.** A search box in the Schema panel filters
  tables (and, for server-level connections, the database list) by name so large
  schemas are quick to navigate.

### Fixed
- **"Unable to load table data … INTERNAL_ERROR"** now returns an actionable
  error. A role lacking `SELECT` on a table (SQLSTATE 42501) yields a clear
  `403 PERMISSION_DENIED` ("the connection's role does not have permission to
  read this table") instead of an opaque 500; other driver statement errors
  surface as `TABLE_DATA_FAILED` with their safe message.

## [0.9.1] — 2026-12-07

### Fixed
- **Much faster, non-hanging database export.** The exporter re-introspected the
  entire database's catalog once per table (O(N²) round-trips) and buffered the
  whole script to a temp file before sending. It now introspects once, reuses the
  cached table metadata, and **streams the SQL directly to the client with
  incremental flushes** — a 100k-row / 9 MB export completes in ~0.1s with an
  immediate first byte instead of appearing hung.
- **Clear export progress.** The Export dialog now shows staged status
  (preparing → generating → saving), a live byte progress bar (or "X written…"
  when size is unknown), an elapsed timer, and the target/mode — instead of a
  disabled "Exporting…" button.

### Added
- **Create Database** for PostgreSQL/MySQL (Schema header **⋯ → Create
  Database…**, and via the database context menu path). Creates an empty
  database, verifies it, and refreshes the explorer — the target for importing a
  DataDeck SQL file.
- **Discoverable Import/Export.** The Schema header now has a **⋯** menu with
  **Create Database…**, **Import SQL (Restore)…**, and **Export SQL…**, so these
  actions no longer require knowing to right-click. The Import dialog explains
  that a new database is provisioned via Create Database first, then imported
  into; a database restore creates its tables.

### Notes
- Creating a single new table inside an already-populated database still requires
  a DataDeck SQL artifact restore into an empty database (which recreates all its
  tables); a standalone table designer is not part of this release.

## [0.9.0] — 2026-12-07

### Changed
- **Desktop-only distribution.** DataDeck now runs solely as the native Tauri
  desktop app on `main`. The browser/PWA install surface was removed: the web
  install button, service-worker registration, the service-worker "reload to
  update" flow, and the PWA manifest are gone. The window loads the embedded
  frontend directly; the Go backend serves the API (and remains usable as a
  server process), but no longer opens a browser tab.

### Verified
- Auto-update (backend `/update/check` + `/update/apply`, sidecar replace +
  re-exec) retains full test coverage and works without the PWA service worker.

## [0.8.9] — 2026-12-07

### Fixed
- **Desktop app failed to start ("backend did not report a listening port").**
  A stale installed build's Go sidecar predated dynamic-port (`PORT=0`) support,
  so it rejected the port the desktop shell assigns and exited, and the app timed
  out. Rebuilt the desktop app and aligned all version sources.

### Changed
- Desktop (Tauri v2) release at 0.8.9: version alignment across `VERSION`,
  backend version metadata, frontend, Docker, and the Tauri manifests
  (`tauri.conf.json`, `Cargo.toml`, `Cargo.lock`).

## [0.7.9] — 2026-12-06

### Added
- **Create connections from a connection URL / connection string.** The Add
  Connection dialog gains a **Connection URL** method alongside the existing
  **Credentials** form. URLs are parsed and normalized on the backend into the
  same internal profile, then tested/saved/encrypted through the identical
  path — so both methods share one validation, encryption, and persistence
  pipeline, and existing saved connections are unchanged.
- Supported URL formats: PostgreSQL (`postgresql://`, `postgres://`, `?schema=`
  and `?sslmode=`), MySQL (`mysql://`), SQL Server (`sqlserver://`, `mssql://`),
  and SQLite (`sqlite://`, `file://`, or a bare path). URL-encoded credentials,
  optional ports, and optional databases (PostgreSQL/SQL Server) are handled;
  unsupported schemes/parameters are rejected with a clear error.

### Security
- Passwords continue to use the existing AES-256-GCM encryption; the raw URL is
  never logged and never returned in API responses or errors.

## [0.7.8] — 2026-12-05

### Added
- **Microsoft SQL Server support** (`sqlserver`), a fully integrated engine
  alongside PostgreSQL, MySQL, and SQLite, backed by the pure-Go
  `github.com/microsoft/go-mssqldb` driver (no ODBC/native client, CGO-free on
  every release target).
  - Connection management: create/test/edit/delete, server-level database
    discovery, TLS-aware connection (encrypt / trust-cert / verify modes),
    password stored via the existing encryption layer.
  - Schema Explorer: schemas (default `dbo`), tables, views, columns with
    identity/computed/default, primary keys, foreign keys, indexes.
  - Data Browser with OFFSET/FETCH pagination, sorting, filtering, and
    primary-key-identity CRUD (INSERT with `OUTPUT INSERTED`).
  - SQL Editor with T-SQL dialect, bracket identifier quoting, and accurate
    result types (exact `decimal`/`money`, `bigint` as string, GUIDs, hex binary,
    `datetime2`/`datetimeoffset`, `rowversion`/`timestamp` as binary).
  - Import/Export using T-SQL syntax.
- A new engine-dialect layer (`dialect`) so pagination, identifier quoting,
  schema qualification, and limit-1 reads are engine-specific without forking the
  shared engine. Existing engines are unchanged in behavior.
- Dev-only SQL Server container (`docker/mssql-compose.yml`) and docs
  (`docs/reference/sqlserver.md`).

### Notes
- SQL Server structure editing (DDL) is read-only in this release. Windows/Entra
  authentication and `GO` batch splitting are not supported yet.
- The SQL Server integration test is opt-in (skips without `DATADECK_TEST_MSSQL_HOST`);
  it was not run in this environment (no Docker), but all unit and cross-platform
  build checks pass.

## [0.6.8] — 2026-12-04

### Fixed
- **macOS release icon now uses the primary app icon.** The `.app` bundle / `.dmg`
  / `.zip` icon was generated from the old `icons/icon-512x512.png` and never
  changed. The packaging script now sources the **black-blue-accent** set
  (`icons/<id>/png/datadeck-<id>-1024.png`), verified to match the primary source
  exactly.

### Changed
- The macOS bundle icon set is selectable at packaging time via
  `DATADECK_APP_ICON=<id>` (default `black-blue-accent`). Adding a directory under
  `frontend/public/icons/<id>/png/` and passing its id builds with that icon — so
  the release icon is dynamic without code changes.

## [0.6.7] — 2026-12-04

### Fixed
- **Update dialog release notes now render as formatted Markdown** instead of
  showing raw `##`/`**`/list markers. The check-for-update dialog interprets
  headings, lists, blockquotes, separators, bold/italic, inline code and links.
  Implemented with a small dependency-free renderer that outputs React nodes
  (never raw HTML), so release content cannot inject markup; links are limited to
  http(s).

## [0.6.6] — 2026-12-04

### Added
- **App icon picker in Settings.** Choose between icon sets with a live preview;
  the selection persists and updates the browser-tab favicon and apple-touch icon
  immediately. Primary is **black-blue-accent**, secondary is **black**.
- The picker renders dynamically from a central `APP_ICONS` catalog
  (`src/lib/app-icon.ts`), so adding a new directory under `public/icons/<id>/`
  (with one catalog entry) makes it appear in Settings automatically alongside a
  preview.

### Changed
- Default PWA manifest and document metadata now use the primary
  black-blue-accent icon set (including a maskable variant).

## [0.6.5] — 2026-12-04

### Fixed
- **Application-wide interaction lock after closing the Keyboard Shortcuts
  dialog.** Opening a Dialog from a modal dropdown menu item left
  `body { pointer-events: none }` behind: the Radix menu's
  `react-remove-scroll` body lock raced with the Dialog's own lock during the
  menu→dialog handoff, so the whole app stopped responding to clicks. The shared
  `DropdownMenu` primitive is now **non-modal** (the app shell never scrolls the
  page, so behavior is unchanged), eliminating the competing lock. This also
  fixes the same lock for the menu-triggered **Report a Bug** dialog and any
  future menu→dialog flow.
- Verified with real browser clicks: after closing (Done, Escape, overlay, and
  repeatedly), `body.pointer-events` returns to `auto` and controls work. Added
  an E2E regression suite (`e2e/dialog-interaction.spec.ts`).

## [0.6.4] — 2026-12-04

### Fixed
- **Auto update now works end-to-end.** The check/download previously ran in the
  browser, but GitHub serves release assets from `release-assets.githubusercontent.com`
  with no `Access-Control-Allow-Origin`, so the download could never complete and
  the flow only opened the release page. The check, download, SHA-256 verification,
  atomic install, and restart now run in the **backend** (no CORS, authoritative
  `runtime.GOOS/GOARCH`), and success is confirmed only after `/health` reports the
  new version. Failed installs roll back to the previous binary.
- **Update button label** is dynamic: `Update to vX.Y.Z` from the latest valid
  release (never hardcoded), with an "Update Unavailable" path (open release page)
  when no asset exists for the platform.
- **Data Browser filters are isolated per tab.** The filter panel's open state is
  now stored on each `TableDataTab` (by stable tab id) and the tab surface is keyed
  by tab id, so opening/applying filters in one tab no longer leaks into another.

### Changed
- macOS auto-update replaces the embedded backend executable (atomically) rather
  than the `.app` bundle, keeping `Info.plist`, resources, icon, and the launcher
  intact; the launcher keeps supervising the same process.
- Windows/Linux are handled by the same backend updater (Windows reports that
  automatic install is unsupported and links to the release page).

## [0.6.3] — 2026-12-03

### Fixed
- **TIME / TIME WITHOUT TIME ZONE** columns no longer display the driver's
  internal representation (e.g. `{48000000000 true}`). PostgreSQL `time`/`timetz`
  values are formatted as `HH:MM:SS` with fractional seconds preserved and **no
  timezone conversion**.
- MySQL `TIME` values render as clock time; `DATE`/`DATETIME`/`TIMESTAMP` keep
  their stored values without locale/timezone shifting. SQLite date/time TEXT is
  passed through verbatim.

### Added
- **JSON Viewer**: click a JSON/JSONB cell (or a JSON-looking object/array in a
  text column) to open a read-only, syntax-highlighted, pretty-printed dialog with
  Compact toggle, Copy JSON, and a graceful raw-value fallback for invalid JSON.
  JSON cells show a compact one-line preview with a `{}` affordance.

### Technical
- New shared value helpers (`isJsonType`, `jsonViewerValue`, `jsonPreview`,
  `formatPGTime`) and theme-aware syntax tokens exposed as Tailwind colors.
- Tests: PostgreSQL TIME (unit + real-PostgreSQL integration), MySQL temporal,
  SQLite temporal/binary, JSON classification and viewer.

## [0.6.2] — 2026-12-03

### Added
- **Theme system**: Light, Dark, and **System** (default). Separate preference
  (`system`/`light`/`dark`) from the resolved theme, follow OS appearance live,
  persist the choice locally, and apply the theme before hydration to avoid a
  flash. New **Settings → Appearance** with a segmented selector.
- **Centralized design tokens**: Light (`:root`) and Dark (`.dark`) semantic
  colors mapped through Tailwind, including success/warning/info, selection,
  hover/active, focus ring, and SQL syntax tokens. The SQL editor and syntax
  highlighting now follow the active theme.
- **Resizable editor/results split** with a persisted height (drag or arrow keys;
  double-click resets).
- **Global toast layer** for cross-cutting feedback (success/error/info,
  auto-dismiss, capped stack); wired to Query History "Copy SQL".
- **Keyboard Shortcuts** dialog in the Help menu; **skip-to-content** link.
- **Numeric/comma data browser alignment** (right-aligned `tabular-nums` for
  numeric columns) and a labeled primary **Run** action.

### Changed
- Destructive schema actions use a dedicated `outline-destructive` style; empty
  structure sections now show their message; boolean flags use a semantic dot +
  text (not color-only).
- Update/Report Bug dialogs gained status icons; added the missing `--muted`
  token; PWA `themeColor` is light/dark aware and the crash screen follows the OS.
- Dialogs are responsive (edge gutters and vertical scroll on small viewports).

### Fixed
- Table structure empty sections rendered blank instead of their "none" message.
- `bg-muted` surfaces (progress track, chips) were transparent due to a missing
  token.

## [0.5.2] — 2026-12-03

### Added
- **In-app update check**: DataDeck queries the official GitHub Releases API on
  launch and every six hours, compares versions with semantic versioning, and
  selects the release asset that matches the user's OS and architecture (macOS
  arm64 → `.dmg`, darwin amd64 / linux / windows → platform archives).
- **Update notification + download**: shows current/latest version and release
  notes, streams the download with byte progress, and verifies the SHA-256
  checksum from the release's `SHA256SUMS` / `checksums.txt` before completing.
  A checksum mismatch aborts without touching the installed app.
- **Remind Me Later**: stores the version and a one-day reminder window locally
  so it survives restarts and never nags more than once per day.
- **Report a bug**: a Help-menu entry opens the official GitHub New Issue page
  with a prefilled title and structured description (version, OS, architecture,
  channel). No credentials, keys, tokens, connection strings, or table data are
  ever included; the user still presses Create on GitHub.

### Notes
- The updater verifies the download but does **not** replace its own running
  executable in place; after verification it opens the official release page to
  finish. Updater state lives in `localStorage`, never in the connection
  metadata database, so user data, credentials, and encryption keys are
  untouched.

## [0.4.2] — 2026-11-26

### Fixed
- Editing a row and setting a **nullable** column to NULL now succeeds (previously
  returned `ROW_IDENTITY_INVALID`, because the filter value converter rejected
  nil in the mutation path). Non-nullable columns return a clear
  `INVALID_COLUMN_VALUE`; the row identity remains the original primary key.

### Added
- **Copy as JSON** for the current row selection (single/multiple/select-all),
  preserving canonical types (BIGINT string, NULL→null, booleans, nested JSON).
- **Inline Add Row**: a non-virtualized editable row in the table data grid with
  type-aware inputs, value/NULL/default modes, auto (generated/identity) columns
  omitted, Save/Cancel (Enter/Escape), validation, duplicate-insert guard, and
  error preservation (the Add Row modal is no longer used).
- **Connection grouping + accordion sidebar**: opt-in groups (create/rename/
  delete/reorder), per-group expand/collapse (collapsed by default, persisted),
  a master "Data Connections" accordion, and per-connection "Move to group" /
  "Remove from group". Legacy connections stay ungrouped; deleting a group keeps
  its connections.

## [0.4.1] — 2026-11-17

### Fixed
- **Refresh Schema** now refetches every cached schema subtree (all databases)
  for server-level PostgreSQL connections, not just the database list; it shows a
  spinning/disabled state, prevents duplicate requests, and reports success or
  failure.
- **Pagination**: compact icon controls (ChevronsLeft/ChevronLeft/ChevronRight/
  ChevronsRight) with larger relative icons, a compact page input, and a working
  **Last** page. The table-data API now supports an opt-in `include_total=true`
  (`COUNT(*)` with the same filters) so the UI can display a real total page count
  and enable Last/direct navigation; when the total is unknown it is never
  invented.

### Added
- **Connection reordering**: drag a connection by its handle (with a drop
  indicator) or use the three-dot menu (Move to Top / Up / Down / Bottom). The
  order persists in a new `sort_order` column (migration 004, backfilled to the
  previous name order) and is written in one transaction via
  `PATCH /connections/order`. New connections append at the bottom, edits keep
  their position, and the UI updates optimistically (rolled back on failure).
- **Delete Table** from the schema explorer table menu, with two-step
  confirmation (warning → type the exact table name). Backend `drop_table` DDL
  (quoted, metadata-validated, never CASCADE; dependency errors surfaced).
- **SQL execution safety guard**: high-risk statements (unfiltered UPDATE/DELETE,
  TRUNCATE, DROP, destructive ALTER, multiple destructive statements) require a
  confirmation dialog; the most destructive require typing `EXECUTE`, and the
  exact confirmed SQL is the SQL executed.
- **SQL export modes**: SQL export offers INSERT-only (default), `CREATE TABLE
  IF NOT EXISTS` + data, and `CREATE TABLE` + data (inline constraints +
  secondary indexes), generated in the active dialect.
- **Import drag-and-drop**: a dropzone (drag/drop, browse, remove, replace) wraps
  the existing upload → validate → execute flow.
- **View Data submenu options**: "View First 100" and "View Last 100" generate
  the SQL, open a query tab and auto-execute it; Last 100 orders by the primary
  key descending (falls back to First 100 with a notice when there is no PK).

### Changed
- **Add Row panel** redesigned: grouped "Fields" / "Database-managed" sections,
  visible column types, type-aware controls (date/boolean/numeric/JSON),
  DEFAULT/NULL mode hints, a fixed footer and field-level validation. Inline add
  was evaluated and deferred in favour of the panel to reuse the proven insert
  path (DEFAULT/identity/generated handling) without destabilizing the
  virtualized grid.
- **Add Column** now uses a **database-aware grouped type selector** (PostgreSQL
  / MySQL / SQLite catalogues) with Length / Precision / Scale fields; the
  dialog receives the connection's engine.
- **Global typography**: the shared `text-xs` scale is now 13px (was 12px, via
  the theme token), the smallest 10/11px labels across modules now use that token
  for consistency, and dialog titles are 18px. Code-editor typography is
  unchanged.
- Delete Database uses an explicit two-step flow (warning → type the database
  name) and shows the connection name.
- Destructive actions (Delete Row / Selected Rows / Table / Database, structure
  drops) are rendered in the destructive (red) treatment.

## [0.4.0] — 2026-11-11

### Added
- Connection color: a per-connection `#RRGGBB` hint with a create/edit color picker,
  a color indicator in the connection list, and a backward-compatible default for
  records saved before colors existed (PRF-03/A).
- Edit connection: `PUT /api/v1/connections/{id}` plus an Edit action in the sidebar.
  Leaving the password blank keeps the stored credential; unrelated metadata is
  preserved and live pools are dropped so the next use reconnects (PRF-03/B).
- Sortable table-data column headers now show a sort-direction icon and a pointer
  cursor so sortability is discoverable.
- Schema management (PRF-04/Phase 2): rename table, add/alter/drop column,
  create/drop index, and add/drop constraint (PRIMARY KEY / UNIQUE / CHECK /
  FOREIGN KEY) through `POST /connections/{id}/table-structure`, driven by the
  Structure tab and the table context menu ("Rename Table…"). Identifiers are
  dialect-quoted and raw fragments validated; PostgreSQL/SQLite run in a
  transaction, MySQL rejects multi-statement changes. Per-engine
  `structure_capabilities` hide unsupported controls (SQLite cannot alter columns
  or add/drop constraints).
- Backup scopes (PRF-04/Phase 3): table-scope backup
  (`POST /connections/{id}/table-backup`) producing a self-contained DataDeck SQL
  artifact (structure + indexes + constraints/FK + data) for one table, and
  connection-scope backup (`POST /connections/{id}/connection-backup`) producing
  a zip of per-database artifacts plus `manifest.json`. Both are pure-Go (no
  external `pg_dump`/`mysqldump`) and record `scope` + `datadeck_version` in the
  manifest. Database-scope export/restore (PRF-02/T17) is unchanged.
- Table-data UX (PRF-04/Phase 4): a direct page-number box with First/Previous/
  Next controls (icon buttons with tooltips) that preserves sort and filters;
  the query execution time now appears as `Query complete HH:MM:SS.mmm` on the
  pagination row, measured by the database (not render time). Sortable headers
  already show their direction icon and pointer cursor.
- Schema explorer UX (PRF-04/Phase 5): the hover-only table shortcuts are gone —
  an always-visible three-dot row menu holds the actions (View Data, New Query,
  Structure, Rename, Refresh, Export, Import, Copy, Count Rows, Copy DDL). Object
  type labels (BASE TABLE, MATERIALIZED VIEW, …) are replaced by leading icons
  (database/table/view/materialized view/schema).

## [0.1.0] — prepared (not yet published)

Initial release: the DataDeck Database Explorer & Table Data Management feature set.

### Added
- Connection profiles with AES-256-GCM encrypted credentials (PostgreSQL, MySQL, SQLite).
- PostgreSQL server-level profiles with multi-database discovery and lazy per-database pools.
- Schema Explorer with lazy metadata loading, table/database context menus, and keyboard access.
- Typed multi-tab workspace (Query / Table Data / Table Structure) with explicit, tab-local
  connection/database binding and an empty-workspace lifecycle.
- Server-side Table Data pagination, sorting, and filtering (typed values, parameter-bound).
- Safe single-row CRUD (insert/update/delete/duplicate) with declared-PK identity,
  optimistic concurrency, and affected-row (0/1/>1) safety.
- Read-only Table Structure inspection (columns, keys, indexes, constraints, foreign keys).
- Table export (CSV/XLSX/SQL) and table import (CSV + restricted INSERT-only SQL, atomic).
- Database SQL export (base tables; schema+data / schema / data) and restore (PostgreSQL/SQLite).
- Database reconnect (database-scoped, fail-closed) and two-phase Delete Database with a
  protected-database policy.
- PWA/static frontend embedded in a single CGO-free Go binary; loopback-only by default.
- `datadeck --version`, `/api/v1/health` version metadata, and a version-consistency validator.

### Notes
- MySQL restore and SQLite database deletion are intentionally disabled (documented policy).
- Database export covers base tables only.
- XLSX import is deferred to a future release.

[0.1.0]: https://github.com/alfiannuha/DataDeck
