package handler

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"

	"github.com/datadeck/datadeck/backend/internal/api/response"
	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/dbscript"
	"github.com/datadeck/datadeck/backend/internal/export"
	"github.com/datadeck/datadeck/backend/internal/model"
	"github.com/datadeck/datadeck/backend/internal/repository"
)

// databaseScriptTimeoutSeconds bounds a database-level export/restore
// (PRF-02/T17): larger than a single table but still bounded. Client
// disconnects cancel the work via the request context.
const databaseScriptTimeoutSeconds = 600

// DatabaseExportRequest is the body for POST /connections/{id}/database-export.
type DatabaseExportRequest struct {
	Database string `json:"database" example:"alpha"`
	Mode     string `json:"mode" example:"schema_data" enums:"schema_data,schema,data"`
}

// DatabaseExport godoc
// @Summary      Export a database as a SQL script
// @Description  Streams a dialect SQL script for the base tables of the explicit database (schema+data / schema-only / data-only). Self-contained: no external pg_dump/mysqldump tooling. Views and other objects are excluded and listed in the artifact header. The target is the explicit connection + database; global/explorer selection is never used.
// @Tags         database
// @Accept       json
// @Produce      application/octet-stream
// @Param        id   path     string                  true "Connection id"
// @Param        body body     handler.DatabaseExportRequest true "Export options"
// @Success      200  {file}   binary
// @Failure      400  {object} response.ErrorEnvelope
// @Failure      404  {object} response.ErrorEnvelope
// @Failure      500  {object} response.ErrorEnvelope
// @Failure      502  {object} response.ErrorEnvelope
// @Router       /connections/{id}/database-export [post]
func (h *ConnectionHandler) DatabaseExport(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "connection id is required")
		return
	}

	var body DatabaseExportRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	mode, err := dbscript.ParseMode(body.Mode)
	if err != nil {
		response.WriteError(w, http.StatusBadRequest, "EXPORT_FORMAT_UNSUPPORTED", err.Error())
		return
	}

	profile, password, effectiveDatabase, ok := h.resolveScriptTarget(w, r, id, body.Database)
	if !ok {
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), databaseScriptTimeoutSeconds*time.Second)
	defer cancel()

	cfg := toDatabaseConfig(profile, password)
	cfg.Database = effectiveDatabase
	source := &databaseScriptSource{
		handler: h,
		id:      id,
		cfg:     cfg,
		driver:  string(profile.Driver),
	}

	manifest := dbscript.Manifest{
		Engine:      string(profile.Driver),
		Database:    effectiveDatabase,
		Mode:        mode,
		GeneratedAt: time.Now(),
		Excluded:    []string{"views", "sequences", "triggers", "functions", "extensions"},
	}

	// Pre-flight the table list and structure BEFORE writing the response body, so
	// the common failure modes (connection error, unsupported engine) still return
	// a JSON error envelope instead of a truncated download. The structure read is
	// a bounded catalog pass (no data), and it is cached on the source so the data
	// phase does not re-introspect.
	if _, err := source.Tables(ctx); err != nil {
		h.databaseScriptError(w, r, err, "database_export_failed")
		return
	}
	if mode != dbscript.ModeData {
		if _, err := source.Structures(ctx); err != nil {
			h.databaseScriptError(w, r, err, "database_export_failed")
			return
		}
	}

	filename := sanitizeFilenamePart(effectiveDatabase) + "_" + string(mode) + "_" +
		time.Now().Format("20060102") + ".sql"
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)

	// Stream directly to the client, flushing after each chunk so the download
	// starts immediately and the UI can show live progress instead of a spinner
	// that looks hung. A mid-stream failure truncates the file (the bytes already
	// sent are valid SQL up to that point); the client sees a short read.
	flusher, _ := w.(http.Flusher)
	pw := &progressWriter{w: w, flusher: flusher}
	if err := dbscript.Export(ctx, pw, manifest, source); err != nil {
		h.logger.Warn("database_export_stream_interrupted",
			slog.String("request_id", chimiddleware.GetReqID(r.Context())),
			slog.Int64("bytes", pw.bytes),
			slog.String("error", err.Error()),
		)
		return
	}
	pw.Flush()
}

// progressWriter flushes to the underlying ResponseWriter periodically so a
// large export is delivered incrementally (TTFB is immediate) and counts bytes
// for logging. Flushing every ~32 KiB keeps syscall overhead low while making the
// stream visibly progressive to the client.
type progressWriter struct {
	w       io.Writer
	flusher http.Flusher
	bytes   int64
}

func (p *progressWriter) Write(b []byte) (int, error) {
	n, err := p.w.Write(b)
	p.bytes += int64(n)
	if p.flusher != nil && p.bytes%32768 < int64(n) {
		p.flusher.Flush()
	}
	return n, err
}

func (p *progressWriter) Flush() {
	if p.flusher != nil {
		p.flusher.Flush()
	}
}

// databaseScriptSource adapts the connection manager to dbscript.Source.
type databaseScriptSource struct {
	handler *ConnectionHandler
	id      string
	cfg     database.Config
	driver  string
	// only, when set, restricts the export to a single relation (table scope).
	only *dbscript.TableRef
	// meta caches one full introspection so data export does not re-introspect
	// the whole database per table (the previous O(N^2) behaviour).
	meta []model.Database
	// structs caches pre-read table structures (preflight) for reuse.
	structs []model.TableStructure
}

// Structures pre-reads and caches every table structure (used for preflight and
// reused by Export so structure is not fetched twice).
func (s *databaseScriptSource) Structures(ctx context.Context) ([]model.TableStructure, error) {
	if s.structs != nil {
		return s.structs, nil
	}
	refs, err := s.Tables(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]model.TableStructure, 0, len(refs))
	for _, ref := range refs {
		st, err := s.handler.manager.TableStructure(ctx, s.id, s.cfg, ref.Schema, ref.Name)
		if err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	s.structs = out
	return out, nil
}

// ensureMeta performs the database introspection once and caches it.
func (s *databaseScriptSource) ensureMeta(ctx context.Context) ([]model.Database, error) {
	if s.meta != nil {
		return s.meta, nil
	}
	databases, err := s.handler.manager.Introspect(ctx, s.id, s.cfg)
	if err != nil {
		return nil, err
	}
	s.meta = databases
	return databases, nil
}

func (s *databaseScriptSource) Tables(ctx context.Context) ([]dbscript.TableRef, error) {
	if s.only != nil {
		return []dbscript.TableRef{*s.only}, nil
	}
	databases, err := s.ensureMeta(ctx)
	if err != nil {
		return nil, err
	}
	return collectBaseTables(databases), nil
}

func (s *databaseScriptSource) Structure(ctx context.Context, ref dbscript.TableRef) (model.TableStructure, error) {
	// Reuse cached structures when preflight already read them; otherwise fetch.
	if s.structs != nil {
		for _, st := range s.structs {
			if st.Table == ref.Name && (ref.Schema == "" || st.Schema == ref.Schema) {
				return st, nil
			}
		}
	}
	return s.handler.manager.TableStructure(ctx, s.id, s.cfg, ref.Schema, ref.Name)
}

func (s *databaseScriptSource) Data(ctx context.Context, ref dbscript.TableRef, w io.Writer) error {
	databases, err := s.ensureMeta(ctx)
	if err != nil {
		return err
	}
	entry := findBaseTable(databases, ref.Schema, ref.Name)
	if entry == nil {
		return fmt.Errorf("%w: %s", database.ErrTableNotFound, qualifiedTableLabel(ref.Schema, ref.Name))
	}
	sink := export.NewSQL(w, export.SQLOptions{
		Driver:      s.driver,
		Schema:      ref.Schema,
		Table:       ref.Name,
		Transaction: false,
	})
	refMeta := database.TableExportRef{
		Schema:     ref.Schema,
		Table:      ref.Name,
		ObjectType: entry.Type,
		Columns:    entry.Columns,
	}
	return s.handler.manager.StreamTableRows(ctx, s.id, s.cfg, refMeta, sink)
}

// findBaseTable resolves a base table by schema/name from an introspection tree.
func findBaseTable(databases []model.Database, schema, name string) *model.Table {
	for i := range databases {
		db := &databases[i]
		for si := range db.Schemas {
			if schema != "" && db.Schemas[si].Name != schema {
				continue
			}
			for ti := range db.Schemas[si].Tables {
				if db.Schemas[si].Tables[ti].Name == name {
					return &db.Schemas[si].Tables[ti]
				}
			}
		}
		for ti := range db.Tables {
			if db.Tables[ti].Name == name {
				return &db.Tables[ti]
			}
		}
	}
	return nil
}

func qualifiedTableLabel(schema, table string) string {
	if schema == "" {
		return table
	}
	return schema + "." + table
}

// collectBaseTables flattens an introspection tree to its base tables.
func collectBaseTables(databases []model.Database) []dbscript.TableRef {
	refs := []dbscript.TableRef{}
	for _, db := range databases {
		for _, schema := range db.Schemas {
			for _, table := range schema.Tables {
				if isBaseTableType(table.Type) {
					refs = append(refs, dbscript.TableRef{Schema: schema.Name, Name: table.Name})
				}
			}
		}
		for _, table := range db.Tables {
			if isBaseTableType(table.Type) {
				refs = append(refs, dbscript.TableRef{Name: table.Name})
			}
		}
	}
	return refs
}

func isBaseTableType(tableType string) bool {
	upper := strings.ToUpper(tableType)
	return strings.Contains(upper, "BASE TABLE") || strings.Contains(upper, "PARTITIONED TABLE")
}

// resolveScriptTarget resolves the profile and effective database for a
// database-level script operation. It writes the appropriate error and returns
// ok=false on failure.
func (h *ConnectionHandler) resolveScriptTarget(w http.ResponseWriter, r *http.Request, id, databaseName string) (*model.ConnectionProfile, string, string, bool) {
	profile, err := h.connections.Get(r.Context(), id)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			response.WriteError(w, http.StatusNotFound, "NOT_FOUND", "connection profile not found")
			return nil, "", "", false
		}
		h.internalError(w, r, "get_connection", err)
		return nil, "", "", false
	}

	password := ""
	if profile.EncryptedPassword != nil {
		plaintext, err := h.cipher.Decrypt(*profile.EncryptedPassword)
		if err != nil {
			h.internalError(w, r, "decrypt_password", err)
			return nil, "", "", false
		}
		password = string(plaintext)
	}

	effectiveDatabase, err := resolveTargetDatabase(profile, databaseName)
	if err != nil {
		writeResolveDatabaseError(w, err)
		return nil, "", "", false
	}
	return profile, password, effectiveDatabase, true
}

// databaseScriptError maps export/restore failures to sanitized API errors.
func (h *ConnectionHandler) databaseScriptError(w http.ResponseWriter, r *http.Request, err error, action string) {
	var sqlErr *database.SQLError
	switch {
	case errors.As(err, &sqlErr):
		response.WriteError(w, http.StatusBadRequest, "RESTORE_ERROR", sqlErr.Message)
	case errors.Is(err, database.ErrNotImplemented):
		response.WriteError(w, http.StatusNotImplemented, "RESTORE_UNSUPPORTED", "this database engine does not support SQL restore")
	case errors.Is(err, database.ErrConnection):
		response.WriteError(w, http.StatusBadGateway, "CONNECTION_ERROR", "unable to connect to the database")
	case errors.Is(err, context.DeadlineExceeded):
		response.WriteError(w, http.StatusGatewayTimeout, "QUERY_TIMEOUT", "the operation exceeded its timeout")
	case errors.Is(err, context.Canceled):
		response.WriteError(w, 499, "QUERY_CANCELED", "the operation was canceled")
	default:
		h.logger.Error(action,
			slog.String("request_id", chimiddleware.GetReqID(r.Context())),
			slog.String("error", err.Error()),
		)
		response.WriteError(w, http.StatusInternalServerError, "INTERNAL_ERROR", "the operation failed")
	}
}
