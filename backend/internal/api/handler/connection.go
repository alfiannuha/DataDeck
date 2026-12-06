// Package handler contains the HTTP handlers for the DataDeck API. Handlers
// validate and translate transport concerns; persistence and target database
// work is delegated to the repository and database packages.
package handler

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	chimiddleware "github.com/go-chi/chi/v5/middleware"

	"github.com/datadeck/datadeck/backend/internal/api/response"
	"github.com/datadeck/datadeck/backend/internal/database"
	"github.com/datadeck/datadeck/backend/internal/model"
	"github.com/datadeck/datadeck/backend/internal/repository"
	"github.com/datadeck/datadeck/backend/internal/security"
)

const (
	maxBodyBytes          = 1 << 20 // 1 MiB request body limit
	defaultPostgresPort   = 5432
	defaultMySQLPort      = 3306
	defaultSQLServerPort  = 1433
	testConnectionTimeout = 10 * time.Second
	// reconnectTimeout bounds one database-scoped reconnect (PRF-02/T16). It is
	// longer than a profile test because it replaces a live pool under load.
	reconnectTimeout = 15 * time.Second
)

// defaultPortFor returns the conventional port for a supported driver.
func defaultPortFor(driver model.Driver) int {
	switch driver {
	case model.DriverMySQL:
		return defaultMySQLPort
	case model.DriverPostgres:
		return defaultPostgresPort
	case model.DriverSQLServer:
		return defaultSQLServerPort
	default:
		return 0
	}
}

// ConnectionHandler serves the connection profile endpoints.
type ConnectionHandler struct {
	connections *repository.ConnectionRepository
	groups      *repository.ConnectionGroupRepository
	manager     *database.Manager
	cipher      *security.Cipher
	logger      *slog.Logger

	// importSessions holds the in-memory table-import upload bindings
	// (connection-scoped, TTL-expiring); see table_import.go.
	importMu       sync.Mutex
	importSessions map[string]*importSession

	// scriptSessions holds the in-memory database-restore upload bindings
	// (PRF-02/T17, TTL-expiring); see database_import.go.
	scriptMu       sync.Mutex
	scriptSessions map[string]*scriptSession

	// deleteTokens holds the in-memory delete-database confirmation tokens
	// (PRF-02/T18, TTL-expiring, single-use) and the per-target in-flight guard.
	deleteMu       sync.Mutex
	deleteTokens   map[string]*deleteToken
	deleteInFlight map[string]bool
}

// NewConnectionHandler constructs a handler for connection profile endpoints.
func NewConnectionHandler(
	connections *repository.ConnectionRepository,
	groups *repository.ConnectionGroupRepository,
	manager *database.Manager,
	cipher *security.Cipher,
	logger *slog.Logger,
) *ConnectionHandler {
	return &ConnectionHandler{
		connections:    connections,
		groups:         groups,
		manager:        manager,
		cipher:         cipher,
		logger:         logger,
		importSessions: map[string]*importSession{},
		scriptSessions: map[string]*scriptSession{},
		deleteTokens:   map[string]*deleteToken{},
		deleteInFlight: map[string]bool{},
	}
}

// ConnectionRequest is the body for creating a connection profile. The password
// is write-only: it is encrypted before persistence and never returned by any
// endpoint.
//
// PRF-01: for `postgres`, `database_name` is an optional default database (a
// PostgreSQL profile may represent a server/instance); for `mysql` and `sqlite`
// it remains required (database / file path).
type ConnectionRequest struct {
	Name         string `json:"name" binding:"required" example:"Local PG"`
	Driver       string `json:"driver" binding:"required" enums:"postgres,mysql,sqlite,sqlserver" example:"postgres"`
	Host         string `json:"host" example:"127.0.0.1"`
	Port         int    `json:"port" example:"5432"`
	DatabaseName string `json:"database_name" example:"app"`
	Username     string `json:"username" example:"appuser"`
	Password     string `json:"password" example:"secret"`
	SSLMode      string `json:"ssl_mode" enums:"disable,allow,prefer,require,verify-ca,verify-full" example:"disable"`
	// Color is an optional #RRGGBB presentation hint; empty means "use default".
	Color string `json:"color" example:"#3b82f6"`
	// ConnectionURL optionally supplies the connection via a URL/connection
	// string. When set it is authoritative for driver/host/port/database/
	// username/password/ssl_mode and the discrete fields are ignored. Parsed and
	// normalized server-side into the same profile the credentials form builds.
	ConnectionURL string `json:"connection_url" example:"postgresql://user:pass@localhost:5432/app"`
}

// ConnectionUpdateRequest is the body for PUT /connections/{id} (PRF-03/B). It
// mirrors ConnectionRequest but `password` is optional: an empty value means
// "keep the stored password" so an edit never requires re-entering credentials.
type ConnectionUpdateRequest struct {
	Name          string `json:"name" binding:"required" example:"Local PG"`
	Driver        string `json:"driver" binding:"required" enums:"postgres,mysql,sqlite,sqlserver" example:"postgres"`
	Host          string `json:"host" example:"127.0.0.1"`
	Port          int    `json:"port" example:"5432"`
	DatabaseName  string `json:"database_name" example:"app"`
	Username      string `json:"username" example:"appuser"`
	Password      string `json:"password" example:"secret"`
	SSLMode       string `json:"ssl_mode" enums:"disable,allow,prefer,require,verify-ca,verify-full" example:"disable"`
	Color         string `json:"color" example:"#3b82f6"`
	ConnectionURL string `json:"connection_url" example:"postgresql://user:pass@localhost:5432/app"`
}

// ConnectionTestRequest is the body for testing connection parameters. It has no
// name because nothing is persisted. `database_name` follows the same
// per-driver optionality as ConnectionRequest.
type ConnectionTestRequest struct {
	Driver        string `json:"driver" binding:"required" enums:"postgres,mysql,sqlite,sqlserver" example:"postgres"`
	Host          string `json:"host" example:"127.0.0.1"`
	Port          int    `json:"port" example:"5432"`
	DatabaseName  string `json:"database_name" example:"app"`
	Username      string `json:"username" example:"appuser"`
	Password      string `json:"password" example:"secret"`
	SSLMode       string `json:"ssl_mode" enums:"disable,allow,prefer,require,verify-ca,verify-full" example:"disable"`
	ConnectionURL string `json:"connection_url" example:"postgresql://user:pass@localhost:5432/app"`
}

// ConnectionResponse is the sanitized API representation of a profile. It never
// carries plaintext or encrypted credentials.
type ConnectionResponse struct {
	ID           string    `json:"id" example:"9f1c7d2e4a6b4e89b88ad5f356bf7312"`
	Name         string    `json:"name" example:"Local PG"`
	Driver       string    `json:"driver" enums:"postgres,mysql,sqlite,sqlserver" example:"postgres"`
	Host         *string   `json:"host" example:"127.0.0.1"`
	Port         *int      `json:"port" example:"5432"`
	DatabaseName string    `json:"database_name" example:"app"`
	Username     *string   `json:"username" example:"appuser"`
	SSLMode      string    `json:"ssl_mode" example:"disable"`
	Color        string    `json:"color" example:"#3b82f6"`
	GroupID      *string   `json:"group_id"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

func newConnectionResponse(profile model.ConnectionProfile) ConnectionResponse {
	return ConnectionResponse{
		ID:           profile.ID,
		Name:         profile.Name,
		Driver:       string(profile.Driver),
		Host:         profile.Host,
		Port:         profile.Port,
		DatabaseName: profile.DatabaseName,
		Username:     profile.Username,
		SSLMode:      profile.SSLMode,
		Color:        profile.Color,
		GroupID:      profile.GroupID,
		CreatedAt:    profile.CreatedAt,
		UpdatedAt:    profile.UpdatedAt,
	}
}

// TestConnectionResponse is returned by the connection test endpoint.
type TestConnectionResponse struct {
	Status string `json:"status" example:"ok"`
}

// DeleteConnectionResponse is returned by the delete endpoint.
type DeleteConnectionResponse struct {
	ID string `json:"id"`
}

// ReconnectRequest is the body for POST /connections/{id}/reconnect (PRF-02/T16).
// `database` is the explicit target; it is required for a server-level
// PostgreSQL profile and must match the profile database for MySQL/SQLite.
type ReconnectRequest struct {
	Database string `json:"database" example:"alpha"`
}

// ReconnectResponse is returned by the reconnect endpoint after the replacement
// pool has been established and health-checked.
type ReconnectResponse struct {
	Status   string `json:"status" example:"ok"`
	Database string `json:"database" example:"alpha"`
}

// List godoc
// @Summary      List connection profiles
// @Description  Returns all persisted connection profiles with credentials omitted.
// @Tags         connections
// @Produce      json
// @Success      200  {object}  response.Envelope{data=[]handler.ConnectionResponse}
// @Failure      500  {object}  response.ErrorEnvelope
// @Router       /connections [get]
func (h *ConnectionHandler) List(w http.ResponseWriter, r *http.Request) {
	profiles, err := h.connections.List(r.Context())
	if err != nil {
		h.repositoryError(w, r, "list_connections", err)
		return
	}
	out := make([]ConnectionResponse, 0, len(profiles))
	for _, profile := range profiles {
		out = append(out, newConnectionResponse(profile))
	}
	response.Success(w, out)
}

// Create godoc
// @Summary      Create a connection profile
// @Description  Validates and persists a profile. The password is encrypted at rest and never returned.
// @Tags         connections
// @Accept       json
// @Produce      json
// @Param        request  body      handler.ConnectionRequest  true  "Connection profile"
// @Success      200      {object}  response.Envelope{data=handler.ConnectionResponse}
// @Failure      400      {object}  response.ErrorEnvelope
// @Failure      500      {object}  response.ErrorEnvelope
// @Router       /connections [post]
func (h *ConnectionHandler) Create(w http.ResponseWriter, r *http.Request) {
	var req ConnectionRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	driver, host, port, database, username, password, sslMode, fieldsErr := resolveConnectionFields(
		req.Driver, req.Host, req.Port, req.DatabaseName, req.Username, req.Password, req.SSLMode, req.ConnectionURL,
	)
	if fieldsErr != nil {
		response.ValidationError(w, fieldsErr.Error())
		return
	}
	profile, err := normalizeRequest(req.Name, driver, host, port, database, username, sslMode, req.Color, true)
	if err != nil {
		response.ValidationError(w, err.Error())
		return
	}

	id, err := newID()
	if err != nil {
		h.internalError(w, r, "generate_id", err)
		return
	}
	profile.ID = id

	if password != "" {
		encrypted, err := h.cipher.Encrypt([]byte(password))
		if err != nil {
			h.internalError(w, r, "encrypt_password", err)
			return
		}
		profile.EncryptedPassword = &encrypted
	}

	if err := h.connections.Create(r.Context(), profile); err != nil {
		h.repositoryError(w, r, "create_connection", err)
		return
	}
	response.Success(w, newConnectionResponse(*profile))
}

// Update godoc
// @Summary      Update a connection profile
// @Description  Replaces the mutable fields of an existing profile (PRF-03/B). An empty password keeps the stored credential; a non-empty one is re-encrypted. Unrelated metadata (SSH fields, created_at) is preserved, and any live pool for the connection is dropped so the next use reconnects with the new settings. Credentials are never returned.
// @Tags         connections
// @Accept       json
// @Produce      json
// @Param        id       path      string                         true  "Connection id"
// @Param        request  body      handler.ConnectionUpdateRequest  true  "Connection profile"
// @Success      200      {object}  response.Envelope{data=handler.ConnectionResponse}
// @Failure      400      {object}  response.ErrorEnvelope
// @Failure      404      {object}  response.ErrorEnvelope
// @Failure      500      {object}  response.ErrorEnvelope
// @Router       /connections/{id} [put]
func (h *ConnectionHandler) Update(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "connection id is required")
		return
	}

	var req ConnectionUpdateRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	existing, err := h.connections.Get(r.Context(), id)
	if err != nil {
		h.repositoryError(w, r, "get_connection", err)
		return
	}

	driver, host, port, database, username, password, sslMode, fieldsErr := resolveConnectionFields(
		req.Driver, req.Host, req.Port, req.DatabaseName, req.Username, req.Password, req.SSLMode, req.ConnectionURL,
	)
	if fieldsErr != nil {
		response.ValidationError(w, fieldsErr.Error())
		return
	}
	profile, err := normalizeRequest(req.Name, driver, host, port, database, username, sslMode, req.Color, true)
	if err != nil {
		response.ValidationError(w, err.Error())
		return
	}
	profile.ID = id
	profile.CreatedAt = existing.CreatedAt

	// Preserve the stored credential unless a new password is supplied, so an
	// edit never requires (or accidentally clears) the password.
	if password != "" {
		encrypted, err := h.cipher.Encrypt([]byte(password))
		if err != nil {
			h.internalError(w, r, "encrypt_password", err)
			return
		}
		profile.EncryptedPassword = &encrypted
	} else {
		profile.EncryptedPassword = existing.EncryptedPassword
	}

	// SSH settings are not edited here; carry them over so unrelated metadata is
	// never dropped by an update.
	profile.SSHEnabled = existing.SSHEnabled
	profile.SSHHost = existing.SSHHost
	profile.SSHPort = existing.SSHPort
	profile.SSHUsername = existing.SSHUsername
	profile.SSHEncryptedPassword = existing.SSHEncryptedPassword
	profile.SSHKeyPath = existing.SSHKeyPath

	if err := h.connections.Update(r.Context(), profile); err != nil {
		h.repositoryError(w, r, "update_connection", err)
		return
	}

	// The saved settings changed; drop any live pools so the next query reopens
	// with the new configuration instead of serving the old connection. This is
	// a safe invalidation: no in-flight query is retried and no data is touched.
	if err := h.manager.CloseConnection(id); err != nil {
		h.internalError(w, r, "close_connection", err)
		return
	}
	response.Success(w, newConnectionResponse(*profile))
}

// Test godoc
// @Summary      Test connection parameters
// @Description  Validates parameters and attempts a temporary connection. Nothing is persisted.
// @Tags         connections
// @Accept       json
// @Produce      json
// @Param        request  body      handler.ConnectionTestRequest  true  "Connection parameters"
// @Success      200      {object}  response.Envelope{data=handler.TestConnectionResponse}
// @Failure      400      {object}  response.ErrorEnvelope
// @Failure      502      {object}  response.ErrorEnvelope
// @Router       /connections/test [post]
func (h *ConnectionHandler) Test(w http.ResponseWriter, r *http.Request) {
	var req ConnectionTestRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	driver, host, port, databaseName, username, password, sslMode, fieldsErr := resolveConnectionFields(
		req.Driver, req.Host, req.Port, req.DatabaseName, req.Username, req.Password, req.SSLMode, req.ConnectionURL,
	)
	if fieldsErr != nil {
		response.ValidationError(w, fieldsErr.Error())
		return
	}
	profile, err := normalizeRequest("", driver, host, port, databaseName, username, sslMode, "", false)
	if err != nil {
		response.ValidationError(w, err.Error())
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), testConnectionTimeout)
	defer cancel()

	if err := h.manager.Test(ctx, toDatabaseConfig(profile, password)); err != nil {
		h.logger.Warn("connection_test_failed",
			"request_id", chimiddleware.GetReqID(r.Context()),
			"driver", string(profile.Driver),
			"error", err.Error(),
		)
		switch {
		case errors.Is(err, database.ErrNoBootstrapDatabase):
			response.WriteError(w, http.StatusBadGateway, "BOOTSTRAP_DATABASE_UNAVAILABLE",
				"no bootstrap database is reachable; provide a database")
		case errors.Is(err, database.ErrDatabaseNotFound):
			response.WriteError(w, http.StatusBadRequest, "DATABASE_NOT_FOUND",
				"the database does not exist")
		case errors.Is(err, database.ErrDatabaseConnectDenied):
			response.WriteError(w, http.StatusBadRequest, "DATABASE_CONNECT_DENIED",
				"the credentials cannot connect to that database")
		default:
			response.WriteError(w, http.StatusBadGateway, "CONNECTION_ERROR",
				"failed to connect with the provided parameters")
		}
		return
	}
	response.Success(w, TestConnectionResponse{Status: "ok"})
}

// ReorderRequest is the body for PATCH /connections/order. ConnectionIDs must
// list every existing connection exactly once, in the desired order.
type ReorderRequest struct {
	ConnectionIDs []string `json:"connection_ids" example:"[\"id-b\",\"id-a\"]"`
}

// Reorder godoc
// @Summary      Reorder connection profiles
// @Description  Persists a manual order. `connection_ids` must be a permutation of every existing connection id (no duplicates/unknown/missing ids); the whole order is rewritten in one transaction and the new ordered list is returned. New connections are appended at the bottom on creation; editing a profile never changes its position.
// @Tags         connections
// @Accept       json
// @Produce      json
// @Param        request  body      handler.ReorderRequest  true  "Ordered connection ids"
// @Success      200      {object}  response.Envelope{data=[]handler.ConnectionResponse}
// @Failure      400      {object}  response.ErrorEnvelope
// @Failure      500      {object}  response.ErrorEnvelope
// @Router       /connections/order [patch]
func (h *ConnectionHandler) Reorder(w http.ResponseWriter, r *http.Request) {
	var req ReorderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	ids := make([]string, 0, len(req.ConnectionIDs))
	for _, raw := range req.ConnectionIDs {
		id := strings.TrimSpace(raw)
		if id == "" {
			response.ValidationError(w, "connection ids must not be empty")
			return
		}
		ids = append(ids, id)
	}
	if err := h.connections.Reorder(r.Context(), ids); err != nil {
		if errors.Is(err, repository.ErrInvalidOrder) {
			response.ValidationError(w, "connection_ids must list every existing connection exactly once")
			return
		}
		h.internalError(w, r, "reorder_connections", err)
		return
	}
	profiles, err := h.connections.List(r.Context())
	if err != nil {
		h.repositoryError(w, r, "list_connections", err)
		return
	}
	out := make([]ConnectionResponse, 0, len(profiles))
	for _, profile := range profiles {
		out = append(out, newConnectionResponse(profile))
	}
	response.Success(w, out)
}

// ConnectionGroupResponse is the sanitized connection-group representation.
type ConnectionGroupResponse struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	SortOrder  int    `json:"sort_order"`
	IsExpanded bool   `json:"is_expanded"`
}

func newGroupResponse(group model.ConnectionGroup) ConnectionGroupResponse {
	return ConnectionGroupResponse{
		ID:         group.ID,
		Name:       group.Name,
		SortOrder:  group.SortOrder,
		IsExpanded: group.IsExpanded,
	}
}

// GroupCreateRequest is the body for POST /connection-groups.
type GroupCreateRequest struct {
	Name string `json:"name" binding:"required" example:"Development"`
}

// GroupUpdateRequest renames a group and/or updates its expanded state.
type GroupUpdateRequest struct {
	Name       string `json:"name,omitempty"`
	IsExpanded *bool  `json:"is_expanded,omitempty"`
}

// GroupReorderRequest persists a manual group order (a full permutation).
type GroupReorderRequest struct {
	GroupIDs []string `json:"group_ids"`
}

// SetConnectionGroupRequest moves a connection into a group (null = ungrouped).
type SetConnectionGroupRequest struct {
	GroupID *string `json:"group_id"`
}

// ListGroups godoc
// @Summary      List connection groups
// @Tags         connection-groups
// @Produce      json
// @Success      200  {object}  response.Envelope{data=[]handler.ConnectionGroupResponse}
// @Router       /connection-groups [get]
func (h *ConnectionHandler) ListGroups(w http.ResponseWriter, r *http.Request) {
	groups, err := h.groups.List(r.Context())
	if err != nil {
		h.internalError(w, r, "list_groups", err)
		return
	}
	out := make([]ConnectionGroupResponse, 0, len(groups))
	for _, group := range groups {
		out = append(out, newGroupResponse(group))
	}
	response.Success(w, out)
}

// CreateGroup godoc
// @Summary      Create a connection group
// @Tags         connection-groups
// @Accept       json
// @Produce      json
// @Router       /connection-groups [post]
func (h *ConnectionHandler) CreateGroup(w http.ResponseWriter, r *http.Request) {
	var req GroupCreateRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		response.ValidationError(w, "group name is required")
		return
	}
	id, err := newID()
	if err != nil {
		h.internalError(w, r, "generate_id", err)
		return
	}
	group := model.ConnectionGroup{ID: id, Name: name}
	if err := h.groups.Create(r.Context(), &group); err != nil {
		if errors.Is(err, repository.ErrConflict) {
			response.WriteError(w, http.StatusConflict, "CONFLICT", "a group with that name already exists")
			return
		}
		h.internalError(w, r, "create_group", err)
		return
	}
	response.Success(w, newGroupResponse(group))
}

// UpdateGroup godoc
// @Summary      Rename a connection group / update expanded state
// @Tags         connection-groups
// @Accept       json
// @Produce      json
// @Router       /connection-groups/{id} [patch]
func (h *ConnectionHandler) UpdateGroup(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "group id is required")
		return
	}
	var req GroupUpdateRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	group, err := h.groups.Get(r.Context(), id)
	if err != nil {
		h.repositoryError(w, r, "get_group", err)
		return
	}
	if name := strings.TrimSpace(req.Name); name != "" {
		group.Name = name
	}
	if req.IsExpanded != nil {
		group.IsExpanded = *req.IsExpanded
	}
	if err := h.groups.Update(r.Context(), &group); err != nil {
		if errors.Is(err, repository.ErrConflict) {
			response.WriteError(w, http.StatusConflict, "CONFLICT", "a group with that name already exists")
			return
		}
		h.repositoryError(w, r, "update_group", err)
		return
	}
	response.Success(w, newGroupResponse(group))
}

// DeleteGroup godoc
// @Summary      Delete a connection group (members become ungrouped)
// @Tags         connection-groups
// @Produce      json
// @Router       /connection-groups/{id} [delete]
func (h *ConnectionHandler) DeleteGroup(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "group id is required")
		return
	}
	if err := h.groups.Delete(r.Context(), id); err != nil {
		h.repositoryError(w, r, "delete_group", err)
		return
	}
	response.Success(w, map[string]string{"id": id})
}

// ReorderGroups godoc
// @Summary      Persist a manual connection-group order
// @Tags         connection-groups
// @Accept       json
// @Produce      json
// @Router       /connection-groups/order [patch]
func (h *ConnectionHandler) ReorderGroups(w http.ResponseWriter, r *http.Request) {
	var req GroupReorderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	ids := make([]string, 0, len(req.GroupIDs))
	for _, raw := range req.GroupIDs {
		id := strings.TrimSpace(raw)
		if id == "" {
			response.ValidationError(w, "group ids must not be empty")
			return
		}
		ids = append(ids, id)
	}
	if err := h.groups.Reorder(r.Context(), ids); err != nil {
		if errors.Is(err, repository.ErrInvalidOrder) {
			response.ValidationError(w, "group_ids must list every existing group exactly once")
			return
		}
		h.internalError(w, r, "reorder_groups", err)
		return
	}
	groups, err := h.groups.List(r.Context())
	if err != nil {
		h.internalError(w, r, "list_groups", err)
		return
	}
	out := make([]ConnectionGroupResponse, 0, len(groups))
	for _, group := range groups {
		out = append(out, newGroupResponse(group))
	}
	response.Success(w, out)
}

// SetConnectionGroup godoc
// @Summary      Move a connection into a group (null = ungrouped)
// @Tags         connections
// @Accept       json
// @Produce      json
// @Router       /connections/{id}/group [patch]
func (h *ConnectionHandler) SetConnectionGroup(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "connection id is required")
		return
	}
	var req SetConnectionGroupRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	var groupID *string
	if req.GroupID != nil {
		trimmed := strings.TrimSpace(*req.GroupID)
		if trimmed != "" {
			groupID = &trimmed
		}
	}
	if err := h.connections.SetGroup(r.Context(), id, groupID); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			response.WriteError(w, http.StatusNotFound, "NOT_FOUND", "connection or group not found")
			return
		}
		h.internalError(w, r, "set_connection_group", err)
		return
	}
	profile, err := h.connections.Get(r.Context(), id)
	if err != nil {
		h.repositoryError(w, r, "get_connection", err)
		return
	}
	response.Success(w, newConnectionResponse(*profile))
}

// ReorderSubset godoc
// @Summary      Reorder a subset of connections (e.g. one group)
// @Description  Permutes the given connections' existing sort_order slots among themselves, leaving other connections and containers untouched. ids must be existing connections without duplicates.
// @Tags         connections
// @Accept       json
// @Produce      json
// @Param        request  body      handler.ReorderRequest  true  "Ordered connection ids (subset)"
// @Success      200      {object}  response.Envelope{data=[]handler.ConnectionResponse}
// @Failure      400      {object}  response.ErrorEnvelope
// @Router       /connections/reorder [patch]
func (h *ConnectionHandler) ReorderSubset(w http.ResponseWriter, r *http.Request) {
	var req ReorderRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	ids := make([]string, 0, len(req.ConnectionIDs))
	for _, raw := range req.ConnectionIDs {
		id := strings.TrimSpace(raw)
		if id == "" {
			response.ValidationError(w, "connection ids must not be empty")
			return
		}
		ids = append(ids, id)
	}
	if err := h.connections.ReorderSubset(r.Context(), ids); err != nil {
		if errors.Is(err, repository.ErrInvalidOrder) {
			response.ValidationError(w, "connection_ids must reference existing connections without duplicates")
			return
		}
		h.internalError(w, r, "reorder_connections_subset", err)
		return
	}
	profiles, err := h.connections.List(r.Context())
	if err != nil {
		h.repositoryError(w, r, "list_connections", err)
		return
	}
	out := make([]ConnectionResponse, 0, len(profiles))
	for _, profile := range profiles {
		out = append(out, newConnectionResponse(profile))
	}
	response.Success(w, out)
}

// Delete godoc
// @Summary      Delete a connection profile
// @Description  Closes any active pool and removes the profile.
// @Tags         connections
// @Produce      json
// @Param        id  path      string  true  "Connection id"
// @Success      200  {object}  response.Envelope{data=handler.DeleteConnectionResponse}
// @Failure      404  {object}  response.ErrorEnvelope
// @Failure      500  {object}  response.ErrorEnvelope
// @Router       /connections/{id} [delete]
func (h *ConnectionHandler) Delete(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "connection id is required")
		return
	}

	if err := h.manager.CloseConnection(id); err != nil {
		h.internalError(w, r, "close_connection", err)
		return
	}
	if err := h.connections.Delete(r.Context(), id); err != nil {
		h.repositoryError(w, r, "delete_connection", err)
		return
	}
	response.Success(w, DeleteConnectionResponse{ID: id})
}

// Reconnect godoc
// @Summary      Reconnect one database of a connection
// @Description  Replaces the pool for the explicit database target with a freshly opened, health-checked one (PRF-02/T16). Database-scoped: other databases on the same server-level profile are untouched. The saved profile and its credentials are reused; nothing is deleted and no SQL is executed. Fails closed (the existing pool is kept on failure) and never replays a mutation.
// @Tags         connections
// @Accept       json
// @Produce      json
// @Param        id       path      string                    true  "Connection id"
// @Param        request  body      handler.ReconnectRequest  false  "Explicit database target (required for server-level PostgreSQL)"
// @Success      200      {object}  response.Envelope{data=handler.ReconnectResponse}
// @Failure      400      {object}  response.ErrorEnvelope
// @Failure      404      {object}  response.ErrorEnvelope
// @Failure      502      {object}  response.ErrorEnvelope
// @Failure      504      {object}  response.ErrorEnvelope
// @Router       /connections/{id}/reconnect [post]
func (h *ConnectionHandler) Reconnect(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		response.ValidationError(w, "connection id is required")
		return
	}

	var req ReconnectRequest
	if !decodeJSON(w, r, &req) {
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

	password := ""
	if profile.EncryptedPassword != nil {
		plaintext, err := h.cipher.Decrypt(*profile.EncryptedPassword)
		if err != nil {
			h.internalError(w, r, "decrypt_password", err)
			return
		}
		password = string(plaintext)
	}

	effectiveDatabase, err := resolveTargetDatabase(profile, req.Database)
	if err != nil {
		writeResolveDatabaseError(w, err)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), reconnectTimeout)
	defer cancel()

	cfg := toDatabaseConfig(profile, password)
	cfg.Database = effectiveDatabase
	if err := h.manager.Reconnect(ctx, id, cfg); err != nil {
		h.logger.Warn("reconnect_failed",
			"request_id", chimiddleware.GetReqID(r.Context()),
			"driver", string(profile.Driver),
			"error", err.Error(),
		)
		h.reconnectError(w, r, err)
		return
	}
	response.Success(w, ReconnectResponse{Status: "ok", Database: effectiveDatabase})
}

// reconnectError maps a reconnect failure to the contract taxonomy. Errors are
// sanitized: no DSN, host, or credentials are ever included.
func (h *ConnectionHandler) reconnectError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		response.WriteError(w, http.StatusGatewayTimeout, "CONNECTION_TIMEOUT", "the reconnect timed out")
	case errors.Is(err, context.Canceled):
		response.WriteError(w, 499, "QUERY_CANCELED", "the reconnect was canceled")
	case errors.Is(err, database.ErrDatabaseNotFound):
		response.WriteError(w, http.StatusBadRequest, "DATABASE_NOT_FOUND", "the requested database does not exist")
	case errors.Is(err, database.ErrDatabaseConnectDenied):
		response.WriteError(w, http.StatusBadRequest, "DATABASE_CONNECT_DENIED", "the connection has no CONNECT permission on that database")
	case errors.Is(err, database.ErrUnsupportedDriver):
		response.ValidationError(w, "the connection driver is not supported yet")
	default:
		response.WriteError(w, http.StatusBadGateway, "CONNECTION_ERROR", "failed to reconnect to the database")
	}
}

func (h *ConnectionHandler) repositoryError(w http.ResponseWriter, r *http.Request, action string, err error) {
	if errors.Is(err, repository.ErrNotFound) {
		response.WriteError(w, http.StatusNotFound, "NOT_FOUND", "connection profile not found")
		return
	}
	h.internalError(w, r, action, err)
}

func (h *ConnectionHandler) internalError(w http.ResponseWriter, r *http.Request, action string, err error) {
	writeInternalError(h.logger, w, r, action, err)
}

// decodeJSON reads a single JSON object from the request body into dst.
//
// Policy (consistent across every JSON endpoint):
//   - Content-Type must be application/json. This blocks cross-origin
//     "simple request" CSRF, which cannot set that type without a preflight.
//   - The body is capped at maxBodyBytes; exceeding it yields a clear
//     validation error rather than a decode failure.
//   - Exactly one JSON value is accepted. Trailing values or garbage are
//     rejected.
//   - Unknown fields are ignored (forward-compatible), while wrong types fail.
//
// Failures never echo the body and always return the standard validation
// envelope.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if !isJSONContentType(r.Header.Get("Content-Type")) {
		response.ValidationError(w, "Content-Type must be application/json")
		return false
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(dst); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			response.ValidationError(w, fmt.Sprintf("request body exceeds the %d byte limit", maxBodyBytes))
			return false
		}
		response.ValidationError(w, "invalid JSON request body")
		return false
	}

	var trailing any
	if err := decoder.Decode(&trailing); !errors.Is(err, io.EOF) {
		response.ValidationError(w, "request body must contain a single JSON object")
		return false
	}
	return true
}

// isJSONContentType accepts `application/json`, optionally with parameters
// (e.g. `; charset=utf-8`).
func isJSONContentType(raw string) bool {
	if strings.TrimSpace(raw) == "" {
		return false
	}
	mediaType, _, err := mime.ParseMediaType(raw)
	if err != nil {
		return false
	}
	return mediaType == "application/json"
}

// Sentinel validation failures for database binding (PRF-01).
var (
	errDatabaseRequired = errors.New("database is required for this connection; select one from GET /connections/{id}/databases")
	errDatabaseMismatch = errors.New("database does not match this connection's database")
)

// resolveTargetDatabase determines the effective database for an operation.
//
// PostgreSQL profiles may bind per request/tab; an explicit request database
// always wins, then the profile's default. When neither exists the request is
// rejected (never silently substituted). MySQL/SQLite are bound to the profile's
// database: a differing request value is rejected as a mismatch.
func resolveTargetDatabase(profile *model.ConnectionProfile, requested string) (string, error) {
	requested = strings.TrimSpace(requested)
	profileDatabase := strings.TrimSpace(profile.DatabaseName)

	switch profile.Driver {
	case model.DriverPostgres, model.DriverSQLServer:
		if requested != "" {
			return requested, nil
		}
		if profileDatabase != "" {
			return profileDatabase, nil
		}
		return "", errDatabaseRequired
	default:
		if requested != "" && requested != profileDatabase {
			return "", errDatabaseMismatch
		}
		return profileDatabase, nil
	}
}

// writeResolveDatabaseError maps a resolveTargetDatabase failure to the contract
// error: a missing PostgreSQL database is DATABASE_REQUIRED (documented in
// docs/api-contract.md §5.6), everything else is a validation error (e.g. a
// MySQL/SQLite database mismatch).
func writeResolveDatabaseError(w http.ResponseWriter, err error) {
	if errors.Is(err, errDatabaseRequired) {
		response.WriteError(w, http.StatusBadRequest, "DATABASE_REQUIRED", err.Error())
		return
	}
	response.ValidationError(w, err.Error())
}

// normalizeRequest validates input and maps it into a profile. name is required
// only for the create endpoint (requireName); /test does not persist a name.
func normalizeRequest(name, driver, host string, port int, databaseName, username, sslMode, color string, requireName bool) (*model.ConnectionProfile, error) {
	name = strings.TrimSpace(name)
	if requireName && name == "" {
		return nil, errors.New("name is required")
	}

	normalizedColor, err := normalizeColor(color)
	if err != nil {
		return nil, err
	}

	driverValue := model.Driver(strings.TrimSpace(driver))
	if driverValue == "" {
		return nil, errors.New("driver is required")
	}

	switch driverValue {
	case model.DriverPostgres, model.DriverMySQL, model.DriverSQLServer:
		host = strings.TrimSpace(host)
		if host == "" {
			return nil, errors.New("host is required")
		}

		if port == 0 {
			port = defaultPortFor(driverValue)
		}
		if port < 1 || port > 65535 {
			return nil, errors.New("port must be between 1 and 65535")
		}

		databaseName = strings.TrimSpace(databaseName)
		// PRF-01: a PostgreSQL profile may represent a server/instance, so the
		// database is an optional default. MySQL still binds to one database.
		if databaseName == "" && driverValue != model.DriverPostgres && driverValue != model.DriverSQLServer {
			return nil, errors.New("database_name is required")
		}

		username = strings.TrimSpace(username)
		if username == "" {
			return nil, errors.New("username is required")
		}

		sslMode = strings.TrimSpace(sslMode)
		if sslMode == "" {
			sslMode = "disable"
		}
		if !validSSLMode(sslMode) {
			return nil, fmt.Errorf("ssl_mode %q is not valid", sslMode)
		}

		return &model.ConnectionProfile{
			Name:         name,
			Driver:       driverValue,
			Host:         &host,
			Port:         &port,
			DatabaseName: databaseName,
			Username:     &username,
			SSLMode:      sslMode,
			Color:        normalizedColor,
		}, nil

	case model.DriverSQLite:
		// SQLite targets a file: no host, port, username or password.
		databasePath := strings.TrimSpace(databaseName)
		if databasePath == "" {
			return nil, errors.New("database_name (file path) is required for sqlite")
		}
		return &model.ConnectionProfile{
			Name:         name,
			Driver:       driverValue,
			DatabaseName: databasePath,
			SSLMode:      "disable",
			Color:        normalizedColor,
		}, nil

	default:
		return nil, fmt.Errorf("driver %q is not supported yet; supported drivers: postgres, mysql, sqlite, sqlserver", driverValue)
	}
}

func validSSLMode(mode string) bool {
	switch mode {
	case "disable", "allow", "prefer", "require", "verify-ca", "verify-full":
		return true
	default:
		return false
	}
}

// normalizeColor validates an optional #RRGGBB color hint. The empty string is
// allowed (meaning "no color assigned"); anything else must be a 7-character hex
// value. The value is lowercased for stable storage/comparison and is never
// interpreted as anything but a presentation string.
func normalizeColor(color string) (string, error) {
	color = strings.TrimSpace(color)
	if color == "" {
		return "", nil
	}
	valid := len(color) == 7 && color[0] == '#'
	if valid {
		for i := 1; i < len(color); i++ {
			c := color[i]
			if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
				valid = false
				break
			}
		}
	}
	if !valid {
		return "", errors.New("color must be a #RRGGBB hex value")
	}
	return strings.ToLower(color), nil
}

func toDatabaseConfig(profile *model.ConnectionProfile, password string) database.Config {
	cfg := database.Config{
		Driver:   profile.Driver,
		Database: profile.DatabaseName,
		Password: password,
		SSLMode:  profile.SSLMode,
	}
	if profile.Host != nil {
		cfg.Host = *profile.Host
	}
	if profile.Port != nil {
		cfg.Port = *profile.Port
	}
	if profile.Username != nil {
		cfg.Username = *profile.Username
	}
	return cfg
}

func newID() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate random id: %w", err)
	}
	return hex.EncodeToString(buf), nil
}
