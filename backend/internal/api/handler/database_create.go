package handler

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/datadeck/datadeck/backend/internal/api/response"
	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/model"
	"github.com/datadeck/datadeck/backend/internal/repository"
)

// databaseCreateTimeoutSeconds bounds CREATE DATABASE (fast, but a cold pool can
// take a moment to open on first use).
const databaseCreateTimeoutSeconds = 60

// DatabaseCreateRequest is the body for POST /connections/{id}/databases.
type DatabaseCreateRequest struct {
	// Name is the new database name (required). It is identifier-quoted and the
	// engine enforces its own naming rules.
	Name string `json:"name" example:"appdb"`
}

// DatabaseCreate godoc
// @Summary      Create an empty database
// @Description  Creates an empty database on the connection's server (PostgreSQL/MySQL). Used to provision a target before importing a DataDeck SQL artifact. The name is dialer-quoted; existence is verified before reporting success. SQLite is a local file and is not supported here.
// @Tags         database
// @Accept       json
// @Produce      json
// @Param        id   path     string                       true "Connection id"
// @Param        body body     handler.DatabaseCreateRequest true "New database"
// @Success      200  {object}  response.Envelope{data=model.DatabaseInfo}
// @Failure      400  {object}  response.ErrorEnvelope
// @Failure      404  {object}  response.ErrorEnvelope
// @Failure      409  {object}  response.ErrorEnvelope
// @Failure      501  {object}  response.ErrorEnvelope
// @Failure      502  {object}  response.ErrorEnvelope
// @Router       /connections/{id}/databases [post]
func (h *ConnectionHandler) DatabaseCreate(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "connection id is required")
		return
	}

	var body DatabaseCreateRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		response.ValidationError(w, "database name is required")
		return
	}

	profile, err := h.connections.Get(r.Context(), id)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			response.WriteError(w, http.StatusNotFound, "NOT_FOUND", "connection profile not found")
			return
		}
		h.internalError(w, r, "get_connection", err)
		return
	}
	if !database.CreateDatabaseSupported(profile.Driver) {
		response.WriteError(w, http.StatusNotImplemented, "DATABASE_CREATE_UNSUPPORTED",
			"create database is not supported for this engine")
		return
	}
	if database.IsProtectedDatabase(profile.Driver, name) {
		response.WriteError(w, http.StatusBadRequest, "DATABASE_CREATE_INVALID",
			"that database name is reserved")
		return
	}

	password := ""
	if profile.EncryptedPassword != nil {
		plaintext, err := h.cipher.Decrypt(*profile.EncryptedPassword)
		if err != nil {
			h.internalError(w, r, "decrypt_password", err)
			return
		}
		password = string(plaintext)
	}

	// Execution config: PostgreSQL creates databases from the maintenance
	// database; MySQL from the profile's database (or any reachable one).
	execCfg := toDatabaseConfig(profile, password)
	if profile.Driver == model.DriverPostgres {
		maintenance := strings.TrimSpace(profile.DatabaseName)
		if maintenance == "" || maintenance == name {
			maintenance = "postgres"
		}
		execCfg.Database = maintenance
	} else if strings.TrimSpace(execCfg.Database) == "" {
		execCfg.Database = "mysql"
	}

	ctx, cancel := context.WithTimeout(r.Context(), databaseCreateTimeoutSeconds*time.Second)
	defer cancel()

	// Pre-existence: creating an existing database must fail cleanly, not 502.
	if exists, err := h.manager.DatabaseExists(ctx, id, execCfg, name); err == nil && exists {
		response.WriteError(w, http.StatusConflict, "DATABASE_ALREADY_EXISTS",
			"a database with that name already exists")
		return
	}

	if err := h.manager.CreateDatabase(ctx, id, execCfg, name); err != nil {
		h.logger.Warn("database_create_failed",
			"connection_id", id, "engine", string(profile.Driver), "database", name, "error", err.Error())
		var sqlErr *database.SQLError
		switch {
		case errors.As(err, &sqlErr):
			response.WriteError(w, http.StatusBadRequest, "DATABASE_CREATE_FAILED", sqlErr.Message)
		case errors.Is(err, database.ErrNotImplemented):
			response.WriteError(w, http.StatusNotImplemented, "DATABASE_CREATE_UNSUPPORTED",
				"create database is not supported for this engine")
		case errors.Is(err, database.ErrConnection):
			response.WriteError(w, http.StatusBadGateway, "CONNECTION_ERROR", "unable to connect to the database")
		default:
			response.WriteError(w, http.StatusBadGateway, "DATABASE_CREATE_FAILED",
				"the database could not be created")
		}
		return
	}

	// Verify existence; never assume success from the statement alone.
	exists, err := h.manager.DatabaseExists(ctx, id, execCfg, name)
	if err != nil || !exists {
		response.WriteError(w, http.StatusBadGateway, "DATABASE_CREATE_OUTCOME_UNKNOWN",
			"the database was not verifiable after creation; check the server")
		return
	}

	response.Success(w, model.DatabaseInfo{Name: name})
}
