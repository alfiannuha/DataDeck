//go:build integration

package database_test

import (
	"context"
	"os"
	"testing"

	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/model"
)

// TestPostgresTimeDecodingIntegration proves the actual driver path (pgx ->
// encodeValue) renders TIME WITHOUT TIME ZONE as clock text, never the internal
// {microseconds valid} representation, and that DATE/TIMESTAMP keep their values.
func TestPostgresTimeDecodingIntegration(t *testing.T) {
	host := os.Getenv("DATADECK_TEST_PG_HOST")
	if host == "" {
		t.Skip("DATADECK_TEST_PG_HOST not set")
	}
	cfg := database.Config{
		Driver:   model.DriverPostgres,
		Host:     host,
		Port:     5432,
		Database: envOr("DATADECK_TEST_PG_DATABASE", "postgres"),
		Username: os.Getenv("DATADECK_TEST_PG_USER"),
		Password: os.Getenv("DATADECK_TEST_PG_PASSWORD"),
		SSLMode:  envOr("DATADECK_TEST_PG_SSLMODE", "disable"),
	}
	ctx := context.Background()
	manager := database.NewManager(database.DefaultOptions(), database.Postgres{})
	db, err := manager.Open(ctx, "timecheck", cfg)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer func() { _ = manager.Close("timecheck", "") }()

	pg := database.Postgres{}
	if _, err := pg.Execute(ctx, db, "CREATE TABLE IF NOT EXISTS dd_time_test(start_time time, end_time time, precise time, dt timestamp, d date)"); err != nil {
		t.Fatalf("create: %v", err)
	}
	defer func() { _, _ = pg.Execute(ctx, db, "DROP TABLE IF EXISTS dd_time_test") }()
	if _, err := pg.Execute(ctx, db, "TRUNCATE dd_time_test"); err != nil {
		t.Fatalf("truncate: %v", err)
	}
	if _, err := pg.Execute(ctx, db, "INSERT INTO dd_time_test VALUES ('08:00:00','23:59:59','08:00:00.123456','2026-12-03 14:30:00','2026-12-03')"); err != nil {
		t.Fatalf("insert: %v", err)
	}

	result, err := pg.Execute(ctx, db,
		"SELECT start_time, end_time, precise, dt, d FROM dd_time_test")
	if err != nil {
		t.Fatalf("execute: %v", err)
	}
	if len(result.Rows) != 1 {
		t.Fatalf("rows = %d, want 1", len(result.Rows))
	}
	row := result.Rows[0]
	want := []any{"08:00:00", "23:59:59", "08:00:00.123456", "2026-12-03T14:30:00Z", "2026-12-03"}
	for i, w := range want {
		if row[i] != w {
			t.Errorf("col %d = %#v, want %#v", i, row[i], w)
		}
	}
}
