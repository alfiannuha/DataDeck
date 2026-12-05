# Microsoft SQL Server

DataDeck supports **Microsoft SQL Server** (v0.7.8+) as a first-class engine
alongside PostgreSQL, MySQL, and SQLite.

## Supported versions

SQL Server 2016 or newer (including Azure SQL Database for the supported
features). Tested against SQL Server 2022. The driver is pure Go
(`github.com/microsoft/go-mssqldb`) — no ODBC, no native client, CGO-free.

## Authentication

- **SQL Server Authentication** (username + password) is supported.
- Windows/Integrated and Microsoft Entra authentication are **not** implemented
  yet; those options are not shown in the UI.

## Connection settings

| Field | Required | Default |
| --- | --- | --- |
| Name | Yes | — |
| Host | Yes | 127.0.0.1 |
| Port | Yes | 1433 |
| Database | No | (server-level; choose a database per tab) |
| Username | Yes | — |
| Password | Yes | — |
| SSL mode | Yes | disable |

A profile without a database is **server-level**: the Explorer lists databases
(from `sys.databases`) and each tab binds to a specific database.

### TLS / encryption

SQL Server uses the same SSL-mode selector as the other engines:

- `disable` / `allow` — encryption is negotiated only if the server requires it
  (DataDeck never forces plaintext).
- `require` — encrypt and **trust the server certificate** (self-signed servers,
  e.g. the dev container). Use only when the certificate cannot be verified.
- `verify-ca` / `verify-full` — encrypt and verify the server certificate against
  the host name.

`TrustServerCertificate` is never enabled implicitly for verified modes.

## Supported features

- Connect / test / edit / delete connections; reconnect.
- Database discovery and per-tab database binding.
- Schema Explorer: schemas (default `dbo`), tables, views, columns (type,
  nullable, default, identity, computed), primary keys, foreign keys, indexes.
- Data Browser: browse, pagination (OFFSET/FETCH), sorting, filtering, row
  selection, copy / copy-as-JSON, inline add/edit/delete (with primary-key
  identity).
- SQL Editor: run T-SQL; results render with accurate type handling.
- Table structure view (read-only — DDL editing is not offered for SQL Server
  yet).
- Import (CSV/SQL) and Export (CSV/XLSX/SQL) using T-SQL syntax and bracket
  identifier quoting.

## Data types

Accurate display for: `bit`, `tinyint`/`smallint`/`int`/`bigint` (as strings when
large), `decimal`/`numeric`/`money`/`smallmoney` (exact string, no float
rounding), `real`/`float`, `char`/`varchar`/`text`, `nchar`/`nvarchar`/`ntext`,
`date`, `time`, `datetime`/`smalldatetime`/`datetime2` (no timezone shift),
`datetimeoffset` (offset preserved), `uniqueidentifier` (canonical UUID),
`binary`/`varbinary`/`image` (hex), `rowversion`/`timestamp` (hex, not a
date/time), `xml`, `sql_variant`. Unsupported/custom types fall back to a safe
text/hex representation.

> Note: SQL Server `timestamp` is the legacy name for `rowversion` (a binary
> version value) — DataDeck shows it as hex, never as a date.

## Known limitations

- DDL structure editing (add/alter/drop column, indexes, constraints) is not
  offered for SQL Server in v0.7.8 (structure is read-only).
- Windows/Integrated and Entra authentication are not supported yet.
- `GO` batch separators in the SQL editor are not split into batches; run each
  batch separately.
- Multiple result sets: the first result set is shown.
- Automatic update for the app is unchanged; this release adds only the driver.

## Local development & testing

A dev-only SQL Server container is provided:

```bash
docker compose -f docker/mssql-compose.yml up -d
# then run the opt-in integration test:
DATADECK_TEST_MSSQL_HOST=127.0.0.1 \
DATADECK_TEST_MSSQL_PASSWORD='DataDeck!Test123' \
go test -tags=integration ./internal/database/ -run TestSQLServerIntegration
```

The integration test skips (NOT RUN) when `DATADECK_TEST_MSSQL_HOST` is unset, so
the default `go test ./...` never requires a database. Unit tests for dialect
quoting/pagination and value encoding run without any server.

## Troubleshooting

- **Login failed**: verify SQL Server Authentication is enabled and the login has
  access to the target database.
- **Certificate errors**: for a self-signed dev server use SSL mode `require`
  (encrypt, trust cert); for production use `verify-full` with a valid
  certificate.
- **No databases listed**: the login may lack permission to see `sys.databases`;
  grant `VIEW ANY DATABASE` or connect to a database directly.
