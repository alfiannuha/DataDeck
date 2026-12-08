package handler

import (
	"context"
	"testing"

	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/model"
)

// progressWriter must count bytes exactly and never short-write.
func TestProgressWriterCountsBytes(t *testing.T) {
	var sink countingWriter
	pw := &progressWriter{w: &sink}
	chunks := [][]byte{[]byte("hello "), []byte("world")}
	for _, c := range chunks {
		if _, err := pw.Write(c); err != nil {
			t.Fatalf("write: %v", err)
		}
	}
	if pw.bytes != 11 {
		t.Errorf("bytes = %d, want 11", pw.bytes)
	}
	if sink.total != 11 {
		t.Errorf("sink total = %d, want 11", sink.total)
	}
}

type countingWriter struct{ total int }

func (c *countingWriter) Write(b []byte) (int, error) { c.total += len(b); return len(b), nil }

// StreamTableRows must reject engines without table streaming rather than
// silently producing empty data.
func TestStreamTableRowsUnsupportedEngine(t *testing.T) {
	m := database.NewManager(database.DefaultOptions())
	err := m.StreamTableRows(context.Background(), "c", database.Config{Driver: model.Driver("bogus")},
		database.TableExportRef{Table: "t", ObjectType: "BASE TABLE", Columns: []model.Column{{Name: "id"}}},
		nil)
	if err == nil {
		t.Fatal("expected error for unsupported engine")
	}
}
