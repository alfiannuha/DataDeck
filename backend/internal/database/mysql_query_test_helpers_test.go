package database

import (
	"encoding/base64"
	"encoding/json"
	"math"
	"testing"
	"time"
)

func TestEncodeMySQLValueIntegers(t *testing.T) {
	if got := encodeMySQLValue("BIGINT", int64(math.MaxInt64)); got != "9223372036854775807" {
		t.Errorf("BIGINT max = %v", got)
	}
	if got := encodeMySQLValue("UNSIGNED BIGINT", uint64(math.MaxUint64)); got != "18446744073709551615" {
		t.Errorf("UNSIGNED BIGINT max = %v", got)
	}
	if got := encodeMySQLValue("INT", int64(-5)); got != int64(-5) && got != "-5" {
		// INT may pass through as number; just ensure it's not mangled.
		t.Errorf("INT = %v", got)
	}
}

func TestEncodeMySQLValueDecimal(t *testing.T) {
	// DECIMAL arrives as []byte from the driver; keep exact text (no float).
	if got := encodeMySQLValue("DECIMAL", []byte("123.4500")); got != "123.4500" {
		t.Errorf("DECIMAL = %v", got)
	}
}

func TestEncodeMySQLValueJSON(t *testing.T) {
	got := encodeMySQLValue("JSON", []byte(`{"a":1}`))
	raw, ok := got.(json.RawMessage)
	if !ok || string(raw) != `{"a":1}` {
		t.Errorf("JSON = %T %v", got, got)
	}
}

func TestEncodeMySQLValueTemporal(t *testing.T) {
	dt := time.Date(2026, 12, 3, 14, 30, 0, 0, time.UTC)
	if got := encodeMySQLValue("DATETIME", dt); got != "2026-12-03T14:30:00Z" {
		t.Errorf("DATETIME = %v", got)
	}
	if got := encodeMySQLValue("DATE", dt); got != "2026-12-03" {
		t.Errorf("DATE = %v", got)
	}
}

func TestEncodeMySQLValueTime(t *testing.T) {
	// TIME without date/timezone: driver yields []byte "HH:MM:SS".
	if got := encodeMySQLValue("TIME", []byte("08:00:00")); got != "08:00:00" {
		t.Errorf("TIME bytes = %v", got)
	}
	// Defensive: if it ever arrives as time.Time, keep only the clock.
	got := encodeMySQLValue("TIME", time.Date(2026, 12, 3, 13, 30, 15, 0, time.UTC))
	if got != "13:30:15" {
		t.Errorf("TIME time.Time = %v", got)
	}
}

func TestEncodeMySQLValueBinary(t *testing.T) {
	input := []byte{0x00, 0x01, 0xff}
	got, ok := encodeMySQLValue("BLOB", input).(string)
	if !ok || got != base64.StdEncoding.EncodeToString(input) {
		t.Errorf("BLOB = %v", got)
	}
}
