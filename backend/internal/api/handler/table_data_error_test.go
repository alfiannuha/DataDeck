package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/model"
)

// Permission-denied table access must return a clear 403 code, not an opaque
// 500 INTERNAL_ERROR (the "Unable to load table data … INTERNAL_ERROR" symptom).
func TestTableDataErrorPermissionDenied(t *testing.T) {
	h, _, _ := newTestHandler(t)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)

	h.tableDataError(rec, req, &database.SQLError{
		Driver:  model.DriverPostgres,
		Code:    "42501",
		Message: "permission denied for table streams",
	})

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403", rec.Code)
	}
	env := decodeEnvelope(t, rec)
	if env.Error == nil || env.Error.Code != "PERMISSION_DENIED" {
		t.Fatalf("error = %+v, want PERMISSION_DENIED", env.Error)
	}
}

// A generic driver statement error should surface its message with a 400 code
// instead of a generic internal error.
func TestTableDataErrorStatementFailure(t *testing.T) {
	h, _, _ := newTestHandler(t)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)

	h.tableDataError(rec, req, &database.SQLError{
		Driver:  model.DriverPostgres,
		Code:    "42P01",
		Message: `relation "nope" does not exist`,
	})

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	env := decodeEnvelope(t, rec)
	if env.Error == nil || env.Error.Code != "TABLE_DATA_FAILED" {
		t.Fatalf("error = %+v, want TABLE_DATA_FAILED", env.Error)
	}
}
