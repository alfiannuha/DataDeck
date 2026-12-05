//go:build integration

package database_test

import (
	"context"
	"os"
	"strconv"
	"testing"

	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/model"
)

// TestSQLServerIntegration exercises connection, introspection, browse, and CRUD
// against a real SQL Server. Skips (NOT RUN) without DATADECK_TEST_MSSQL_HOST
// (and typically a docker-compose mssql service — see docs/development/sqlserver).
func TestSQLServerIntegration(t *testing.T) {
	host := os.Getenv("DATADECK_TEST_MSSQL_HOST")
	if host == "" {
		t.Skip("DATADECK_TEST_MSSQL_HOST not set; skipping SQL Server integration test")
	}
	port := 1433
	if raw := os.Getenv("DATADECK_TEST_MSSQL_PORT"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil {
			t.Fatalf("invalid DATADECK_TEST_MSSQL_PORT %q: %v", raw, err)
		}
		port = value
	}
	cfg := database.Config{
		Driver:   model.DriverSQLServer,
		Host:     host,
		Port:     port,
		Database: envOr("DATADECK_TEST_MSSQL_DATABASE", "master"),
		Username: envOr("DATADECK_TEST_MSSQL_USER", "sa"),
		Password: os.Getenv("DATADECK_TEST_MSSQL_PASSWORD"),
		SSLMode:  envOr("DATADECK_TEST_MSSQL_SSLMODE", "require"),
	}

	ctx := context.Background()
	manager := database.NewManager(database.DefaultOptions(), database.SQLServer{})
	if err := manager.Test(ctx, cfg); err != nil {
		t.Fatalf("Test() error = %v", err)
	}
	db, err := manager.Open(ctx, "mssql-itest", cfg)
	if err != nil {
		t.Fatalf("Open() error = %v", err)
	}
	defer func() { _ = manager.Close("mssql-itest", cfg.Database) }()

	_, err = database.SQLServer{}.Execute(ctx, db, `
IF OBJECT_ID('dbo.datadeck_itest', 'U') IS NOT NULL DROP TABLE dbo.datadeck_itest;
CREATE TABLE dbo.datadeck_itest (
  id INT IDENTITY PRIMARY KEY,
  amount DECIMAL(18,4) NULL,
  flag BIT NULL,
  guid UNIQUEIDENTIFIER NULL,
  ts DATETIME2 NULL,
  d DATE NULL,
  t TIME NULL,
  blob VARBINARY(64) NULL
);
INSERT INTO dbo.datadeck_itest (amount, flag, guid, ts, d, t, blob)
VALUES (123.45, 1, NEWID(), '2026-12-03T14:30:00', '2026-12-03', '08:00:00', 0x00FF);
`)
	if err != nil {
		t.Fatalf("setup: %v", err)
	}

	// Browse via the shared engine (OFFSET/FETCH pagination path).
	page, err := manager.BrowseTable(ctx, "mssql-itest", cfg, database.TableBrowseRequest{
		Schema: "dbo", Table: "datadeck_itest", Limit: 10,
		Sort: &model.TableSort{Column: "id", Direction: "asc"},
	})
	if err != nil {
		t.Fatalf("browse: %v", err)
	}
	if len(page.Rows) != 1 {
		t.Fatalf("browse rows = %d, want 1", len(page.Rows))
	}
	// amount must be the exact decimal string, not a float.
	row := page.Rows[0]
	if len(row) < 2 || row[1] != "123.4500" {
		t.Errorf("amount = %v, want \"123.4500\"", row[1])
	}

	// Introspection sanity: the table is present with a PK.
	databases, err := manager.Introspect(ctx, "mssql-itest", cfg)
	if err != nil {
		t.Fatalf("introspect: %v", err)
	}
	found := false
	for _, d := range databases {
		for _, s := range d.Schemas {
			for _, tbl := range s.Tables {
				if tbl.Name == "datadeck_itest" && tbl.PrimaryKey != nil {
					found = true
				}
			}
		}
	}
	if !found {
		t.Error("datadeck_itest with primary key not found via introspection")
	}

	_, _ = database.SQLServer{}.Execute(ctx, db, "DROP TABLE dbo.datadeck_itest")
}
