package handler

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/datadeck/datadeck/backend/internal/api/response"
	"github.com/datadeck/datadeck/backend/internal/updater"
	"github.com/datadeck/datadeck/backend/internal/version"
)

// UpdateHandler serves the backend-owned self-update flow. Doing check/download/
// install on the server avoids the CORS block on GitHub release assets (they are
// served from release-assets.githubusercontent.com without
// Access-Control-Allow-Origin, so a browser fetch can never complete).
type UpdateHandler struct {
	logger *slog.Logger
	// restart is injectable for tests; defaults to updater.Restart.
	restart func(string) error
}

// NewUpdateHandler builds the handler.
func NewUpdateHandler(logger *slog.Logger) *UpdateHandler {
	return &UpdateHandler{logger: logger, restart: updater.Restart}
}

// Check godoc
// @Summary      Check for an update
// @Description  Returns the latest stable release and the resolved host asset.
func (h *UpdateHandler) Check(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	status, err := updater.Check(ctx, nil, version.Version, version.Channel)
	if err != nil {
		response.WriteError(w, http.StatusBadGateway, response.CodeInternalError, err.Error())
		return
	}
	response.Success(w, status)
}

type applyRequest struct {
	LatestVersion string `json:"latest_version"`
	AssetName     string `json:"asset_name"`
	AssetURL      string `json:"asset_url"`
	ChecksumURL   string `json:"checksum_url"`
}

// Apply godoc
// @Summary      Download, verify and install an update
// @Description  Fetches the resolved asset, verifies its SHA-256, atomically
// @Description  replaces the executable (with rollback on failure) and restarts.
func (h *UpdateHandler) Apply(w http.ResponseWriter, r *http.Request) {
	var req applyRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.AssetURL == "" || req.AssetName == "" || req.LatestVersion == "" {
		response.ValidationError(w, "latest_version, asset_name and asset_url are required")
		return
	}
	if !updater.CanSelfRestart() {
		response.WriteError(w, http.StatusNotImplemented, response.CodeValidationError,
			"automatic update is not supported on this platform; use the release page")
		return
	}

	status := updater.ReleaseStatus{
		CurrentVersion: version.Version,
		LatestVersion:  req.LatestVersion,
		Available:      true,
	}
	up := &updater.Updater{CurrentVersion: version.Version}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()

	result, rollback, err := up.Do(ctx, status, req.AssetURL, req.ChecksumURL, req.AssetName)
	if err != nil {
		h.logger.Error("update_apply_failed", slog.String("error", err.Error()))
		response.WriteError(w, http.StatusBadGateway, response.CodeInternalError, "update failed: "+err.Error())
		return
	}

	// Success: respond first so the client sees the result, then re-exec the new
	// binary after a short delay (flushes the response and closes the body).
	response.Success(w, result)
	h.logger.Info("update_installed", slog.String("version", result.NewVersion))

	go func() {
		time.Sleep(400 * time.Millisecond)
		if err := h.restart(executablePath()); err != nil {
			// Restart failed after install: attempt rollback so the running app
			// keeps working on the previous binary.
			if rollback != nil {
				if rbErr := rollback(); rbErr != nil {
					h.logger.Error("update_rollback_failed", slog.String("error", rbErr.Error()))
				} else {
					h.logger.Warn("update_rollback_after_restart_failure")
				}
			}
			h.logger.Error("update_restart_failed", slog.String("error", err.Error()))
		}
	}()
}

// executablePath resolves the running backend binary, following symlinks.
func executablePath() string {
	if exe, err := os.Executable(); err == nil {
		if resolved, err := filepath.EvalSymlinks(exe); err == nil {
			return resolved
		}
		return exe
	}
	return ""
}
