package database

import (
	"database/sql"
	"encoding/hex"
	"strings"
	"testing"
	"time"

	"github.com/shopspring/decimal"

	"github.com/datadeck/datadeck/backend/internal/model"
)

func TestSQLServerCapabilities(t *testing.T) {
	caps := SQLServer{}.Capabilities()
	if caps.Dialect != "sqlserver" || !caps.Schemas || !caps.BracketQuote {
		t.Fatalf("caps = %+v", caps)
	}
	if caps.Pagination != "offset_fetch" || caps.DefaultSchema != "dbo" {
		t.Errorf("pagination/default schema = %q/%q", caps.Pagination, caps.DefaultSchema)
	}
}

func TestSQLServerDialectQuoting(t *testing.T) {
	d := dialectFor(SQLServer{}.Capabilities())
	if got := d.quoteIdentifier("my table"); got != "[my table]" {
		t.Errorf("quote = %q", got)
	}
	if got := d.quoteIdentifier("weird]name"); got != "[weird]]name]" {
		t.Errorf("bracket escape = %q", got)
	}
	if got := d.qualify("dbo", "users"); got != "[dbo].[users]" {
		t.Errorf("qualify = %q", got)
	}
	if got := d.qualify("", "users"); got != "[users]" {
		t.Errorf("qualify bare = %q", got)
	}
	// Bare table gets the default schema for SQL Server.
	if got := d.resolveSchema("", model.DriverSQLServer); got != "dbo" {
		t.Errorf("resolveSchema default = %q", got)
	}
	if got := d.resolveSchema("sales", model.DriverSQLServer); got != "sales" {
		t.Errorf("resolveSchema explicit = %q", got)
	}
}

func TestSQLServerPagination(t *testing.T) {
	d := dialectFor(SQLServer{}.Capabilities())
	got := d.pageSql("[id], [name]", "[dbo].[users]", " WHERE [id] > @p1", " ORDER BY [id] ASC", 101, 200)
	if !strings.Contains(got, "OFFSET 200 ROWS FETCH NEXT 101 ROWS ONLY") {
		t.Errorf("pageSql = %q", got)
	}
	if strings.Contains(strings.ToUpper(got), "LIMIT") {
		t.Errorf("SQL Server pageSql must not use LIMIT: %q", got)
	}
	// Without ORDER BY, OFFSET/FETCH needs a deterministic order — a constant is
	// injected rather than emitting invalid SQL.
	got = d.pageSql("*", "[dbo].[t]", "", "", 10, 0)
	if !strings.Contains(got, "ORDER BY (SELECT NULL)") {
		t.Errorf("pageSql without order = %q", got)
	}
	// LIMIT 1 reads use TOP 1 on SQL Server.
	if got := d.limitOneSql("1", "[dbo].[t]", " WHERE [id] = @p1"); !strings.HasPrefix(got, "SELECT TOP 1 ") {
		t.Errorf("limitOneSql = %q", got)
	}
}

func TestSQLServerValueEncoding(t *testing.T) {
	if got := encodeSQLServerValue("bigint", int64(9007199254740993)); got != "9007199254740993" {
		t.Errorf("bigint = %v", got)
	}
	if got := encodeSQLServerValue("int", int32(42)); got != "42" {
		t.Errorf("int = %v", got)
	}
	dec := decimal.RequireFromString("123.4500")
	if got := encodeSQLServerValue("decimal", dec); got != "123.45" && got != "123.4500" {
		t.Errorf("decimal = %v", got)
	}
	if got := encodeSQLServerValue("bit", true); got != true {
		t.Errorf("bit = %v", got)
	}
	// uniqueidentifier mixed-endian: {00112233-4455-6677-8899-aabbccddeeff}
	raw := []byte{0x33, 0x22, 0x11, 0x00, 0x55, 0x44, 0x77, 0x66, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff}
	if got := encodeSQLServerValue("uniqueidentifier", raw); got != "00112233-4455-6677-8899-aabbccddeeff" {
		t.Errorf("guid = %v", got)
	}
	// varbinary → hex.
	if got := encodeSQLServerValue("varbinary", []byte{0x00, 0xff}); got != hex.EncodeToString([]byte{0x00, 0xff}) {
		t.Errorf("varbinary = %v", got)
	}
	// datetimeoffset preserves offset.
	loc := time.FixedZone("+07", 7*3600)
	ts := time.Date(2026, 12, 3, 14, 30, 0, 0, loc)
	got := encodeSQLServerValue("datetimeoffset", ts)
	if !strings.Contains(got.(string), "+07:00") {
		t.Errorf("datetimeoffset = %v, want offset preserved", got)
	}
	// datetime2 has no offset; wall clock preserved with no Z suffix.
	ts2 := time.Date(2026, 12, 3, 14, 30, 0, 0, time.UTC)
	if got := encodeSQLServerValue("datetime2", ts2); strings.Contains(got.(string), "+") || strings.Contains(got.(string), "Z") {
		t.Errorf("datetime2 should not carry offset/zone: %v", got)
	}
	if got := encodeSQLServerValue("date", ts2); got != "2026-12-03" {
		t.Errorf("date = %v", got)
	}
	if got := encodeSQLServerValue("time", time.Date(0, 1, 1, 8, 0, 0, 0, time.UTC)); !strings.HasPrefix(got.(string), "08:00:00") {
		t.Errorf("time = %v", got)
	}
	if got := encodeSQLServerValue("int", nil); got != nil {
		t.Errorf("nil = %v", got)
	}
}

func TestSQLServerDisplayType(t *testing.T) {
	if got := sqlServerDisplayType("nvarchar", nullInt(100), 0, 0); got != "nvarchar(50)" {
		t.Errorf("nvarchar display = %q", got)
	}
	if got := sqlServerDisplayType("varchar", nullInt(-1), 0, 0); got != "varchar(max)" {
		t.Errorf("varchar(max) = %q", got)
	}
	if got := sqlServerDisplayType("decimal", nullInt(0), 18, 2); got != "decimal(18,2)" {
		t.Errorf("decimal display = %q", got)
	}
	if got := sqlServerDisplayType("int", nullInt(0), 0, 0); got != "int" {
		t.Errorf("int display = %q", got)
	}
}

func nullInt(v int64) sql.NullInt64 { return sql.NullInt64{Int64: v, Valid: true} }
