package database

import (
	"context"
	"crypto/tls"
	"database/sql"
	"errors"
	"fmt"
	"time"

	mssql "github.com/microsoft/go-mssqldb"
	"github.com/microsoft/go-mssqldb/msdsn"

	"github.com/datadeck/datadeck/backend/internal/model"
)

// SQLServer is the Microsoft SQL Server connector, backed by the pure-Go
// github.com/microsoft/go-mssqldb driver (no ODBC / native client, CGO-free).
//
// Authentication: SQL Server authentication (username/password). Integrated /
// Windows / Entra auth are not exposed yet (see docs).
type SQLServer struct{}

// Name returns the driver identifier. It must match model.DriverSQLServer
// everywhere ("sqlserver"; never "mssql"/"sql_server").
func (SQLServer) Name() model.Driver { return model.DriverSQLServer }

// Capabilities reports the SQL Server feature set. SQL Server has a schema level
// (default "dbo"), bracket identifier quoting, OFFSET/FETCH pagination, and
// T-SQL dialect. DDL structure editing is not offered in v0.7.8.
func (SQLServer) Capabilities() model.Capabilities {
	return model.Capabilities{
		Schemas:           true,
		ForeignKeys:       true,
		Indexes:           true,
		SSL:               true,
		SSH:               false,
		MultipleDatabases: true,
		Dialect:           "sqlserver",
		IdentifierQuote:   "]",
		BracketQuote:      true,
		Pagination:        "offset_fetch",
		DefaultSchema:     "dbo",
		TableExport:       true,
		ExportFormats:     []string{"csv", "xlsx", "sql"},
		TableImport:       true,
		ImportFormats:     []string{"csv", "sql"},
	}
}

// Open creates a lazy connection pool using go-mssqldb. The pool is not usable
// until the manager pings it.
func (SQLServer) Open(ctx context.Context, cfg Config, opts Options) (*sql.DB, error) {
	connector, err := sqlServerConnector(cfg)
	if err != nil {
		return nil, fmt.Errorf("open sqlserver: %w", err)
	}
	db := sql.OpenDB(connector)
	applyPoolOptions(db, opts)
	return db, nil
}

// Ping verifies the pool can reach the server within ctx's deadline.
func (SQLServer) Ping(ctx context.Context, db *sql.DB) error {
	return db.PingContext(ctx)
}

// Introspect reads the current database's schemas/tables into the neutral model.
func (SQLServer) Introspect(ctx context.Context, db *sql.DB) ([]model.Database, error) {
	return introspectSQLServer(ctx, db)
}

// sqlServerConnector builds a go-mssqldb connector from the resolved config. It
// uses NewConnectorWithProcessQueryText so the shared "?" placeholder builder
// works; the DSN never appears in logs. TLS follows cfg.SSLMode (see
// sqlServerEncryption); trust-server-certificate is opt-in via "require"/prefer
// semantics and never silently disables encryption by default.
func sqlServerConnector(cfg Config) (*mssql.Connector, error) {
	config := msdsn.Config{
		Host:                   cfg.Host,
		Port:                   uint64(cfg.Port),
		Database:               cfg.Database,
		User:                   cfg.Username,
		Password:               cfg.Password,
		AppName:                "DataDeck",
		Encryption:             sqlServerEncryption(cfg.SSLMode),
		DialTimeout:            15 * time.Second,
		ConnTimeout:            30 * time.Second,
		TrustServerCertificate: sqlServerTrustCert(cfg.SSLMode),
	}
	if cfg.Port == 0 {
		config.Port = 1433
	}
	// For verified modes attach a TLSConfig with ServerName so the certificate
	// hostname is checked; go-mssqldb otherwise uses TrustServerCertificate.
	if enc := sqlServerEncryption(cfg.SSLMode); enc != msdsn.EncryptionOff && !config.TrustServerCertificate {
		config.TLSConfig = &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12}
	}
	return mssql.NewConnectorWithProcessQueryText(config), nil
}

// sqlServerEncryption maps DataDeck SSL modes to the driver's Encryption level.
// Default (disable/empty) still negotiates encryption when the server requires
// it (EncryptionOff means "encrypt only if server requires"); we never force
// plaintext. "require"/"verify-*" demand encryption.
func sqlServerEncryption(sslMode string) msdsn.Encryption {
	switch sslMode {
	case "", "disable", "allow":
		return msdsn.EncryptionOff
	case "prefer", "require":
		return msdsn.EncryptionRequired
	case "verify-ca", "verify-full":
		return msdsn.EncryptionRequired
	default:
		return msdsn.EncryptionOff
	}
}

// sqlServerTrustCert reports whether the server certificate is trusted without
// verification. Only the "require" mode (encrypt but don't verify) opts in; the
// default and verify-* modes verify the certificate.
func sqlServerTrustCert(sslMode string) bool {
	return sslMode == "require"
}

// errSQLServerUnsupported is returned for operations not implemented for SQL
// Server in this release.
var errSQLServerUnsupported = errors.New("operation not supported for SQL Server")
