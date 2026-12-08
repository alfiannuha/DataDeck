package database

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/datadeck/datadeck/backend/internal/model"
)

// ExportTable streams every row of one relation through the sink (PRF-02/T14).
// The relation is first resolved against introspection metadata; the SELECT is
// built from quoted identifiers and the driver's canonical row encoder — the
// same values (BIGINT-as-string, NULL, JSON) the browser shows. The stream is
// bounded by the caller's context (handler timeout) and the driver cursor.
//
// SQL export requires a mutable base table and always excludes generated and
// identity columns (they cannot be part of an INSERT); views and materialized
// views map to ErrExportFormatUnsupported. Filter/sort semantics are identical
// to BrowseTable (tableWhereAndOrder).
func (m *Manager) ExportTable(ctx context.Context, id string, cfg Config, req model.TableExportRequest, sink ExportSink) error {
	connector, ok := m.connectors[cfg.Driver]
	if !ok {
		return fmt.Errorf("%w: %s", ErrUnsupportedDriver, cfg.Driver)
	}

	// Exporting is not streaming without a connector that implements it. This
	// fails fast before any pool is opened.
	streamer, ok := connector.(TableStreamer)
	if !ok {
		return fmt.Errorf("%w: table streaming is not implemented for %s", ErrNotImplemented, cfg.Driver)
	}

	db, err := m.Open(ctx, id, cfg)
	if err != nil {
		return err
	}

	databases, err := connector.Introspect(ctx, db)
	if err != nil && (errors.Is(err, ErrConnection) || errors.Is(err, ErrDatabaseNotFound) || errors.Is(err, ErrDatabaseConnectDenied)) {
		m.evict(id, cfg)
	}
	if err != nil {
		return err
	}
	entry, ok := findTable(databases, cfg.Driver, req.Schema, req.Table)
	if !ok {
		return fmt.Errorf("%w: %s", ErrTableNotFound, qualifiedLabel(req.Schema, req.Table))
	}

	columns := sortedColumns(entry.Columns)
	if len(columns) == 0 {
		return ErrNoExportableColumns
	}
	// SQL scripts can only replay INSERTable data; defensive even though the
	// handler sets InsertableOnly for the sql format.
	if req.Format == "sql" || req.InsertableOnly {
		if !isBaseTable(entry.Type) {
			return fmt.Errorf("%w: %s", ErrExportFormatUnsupported, qualifiedLabel(req.Schema, req.Table))
		}
		columns, err = insertableColumns(columns)
		if err != nil {
			return err
		}
	}

	return m.exportTableWith(ctx, id, cfg, connector, streamer, db, entry, columns, req.Sort, req.Filters, sink)
}

// streamTableOpener is the subset of Connector needed to stream one table's rows.
type streamTableOpener interface {
	StreamTable(ctx context.Context, db *sql.DB, sqlText string, args []any, emit func(row []any) error) error
}

// exportTableWith builds and streams the SELECT for one already-resolved table
// (its metadata and the columns to project are supplied by the caller). Sharing
// this with StreamTableRows lets the database exporter stream every table from a
// single introspection instead of re-introspecting the whole database per table
// (which made large exports O(N^2) in catalog round-trips).
func (m *Manager) exportTableWith(
	ctx context.Context, id string, cfg Config, connector Connector, streamer streamTableOpener,
	db *sql.DB, entry *model.Table, columns []model.Column, sort *model.TableSort, filters []model.TableFilter, sink ExportSink,
) error {
	d := dialectFor(connector.Capabilities())
	schemaForSQL := d.resolveSchema(cfg.Database, cfg.Driver)
	if entry.Schema != "" {
		schemaForSQL = d.resolveSchema(entry.Schema, cfg.Driver)
	}
	projection := make([]string, len(columns))
	for i, column := range columns {
		projection[i] = d.quoteIdentifier(column.Name)
	}

	whereClause, filterArgs, orderBy, err := tableWhereAndOrder(d, string(cfg.Driver), entry, columns, sort, filters)
	if err != nil {
		return err
	}
	sqlText := "SELECT " + strings.Join(projection, ", ") + " FROM " + d.qualify(schemaForSQL, entry.Name) + whereClause + orderBy

	qcols := make([]model.QueryColumn, len(columns))
	for i, column := range columns {
		qcols[i] = model.QueryColumn{Name: column.Name, Type: strings.ToUpper(column.DataType)}
	}
	if err := sink.Begin(qcols); err != nil {
		return fmt.Errorf("export start: %w", err)
	}

	// A sink error cancels the cursor and is returned unchanged by the
	// streamer, so an export-aborting condition (e.g. the XLSX row cap) arrives
	// intact for the handler to map to an error code.
	err = streamer.StreamTable(ctx, db, sqlText, filterArgs, func(row []any) error {
		return sink.Write(row)
	})
	if err != nil && (errors.Is(err, ErrConnection) || errors.Is(err, ErrDatabaseNotFound) || errors.Is(err, ErrDatabaseConnectDenied)) {
		m.evict(id, cfg)
	}
	return err
}

// StreamTableRows streams one base table's INSERT rows using table metadata the
// caller already has (from a single database introspection), so a whole-database
// export does not re-introspect per table. It mirrors ExportTable's SQL semantics
// (insertable columns only, quoted identifiers, canonical value encoding).
func (m *Manager) StreamTableRows(ctx context.Context, id string, cfg Config, ref TableExportRef, sink ExportSink) error {
	connector, ok := m.connectors[cfg.Driver]
	if !ok {
		return fmt.Errorf("%w: %s", ErrUnsupportedDriver, cfg.Driver)
	}
	streamer, ok := connector.(streamTableOpener)
	if !ok {
		return fmt.Errorf("%w: table streaming is not implemented for %s", ErrNotImplemented, cfg.Driver)
	}
	db, err := m.Open(ctx, id, cfg)
	if err != nil {
		return err
	}
	entry := &model.Table{Schema: ref.Schema, Name: ref.Table, Type: ref.ObjectType, Columns: ref.Columns}
	columns, err := insertableColumns(ref.Columns)
	if err != nil {
		return err
	}
	return m.exportTableWith(ctx, id, cfg, connector, streamer, db, entry, columns, nil, nil, sink)
}

// TableExportRef carries already-introspected metadata for StreamTableRows.
type TableExportRef struct {
	Schema     string
	Table      string
	ObjectType string
	Columns    []model.Column
}
