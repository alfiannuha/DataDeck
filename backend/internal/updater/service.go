package updater

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
)

// ErrPlatformUnsupported is returned when the host platform cannot self-install.
var ErrPlatformUnsupported = errors.New("automatic update is not supported on this platform")

// Result is the outcome of a full update run.
type Result struct {
	PreviousVersion string `json:"previous_version"`
	NewVersion      string `json:"new_version"`
	RestartRequired bool   `json:"restart_required"`
}

// Updater performs a full verified update. All fields are explicit so it is
// testable without a real GitHub (URLs and the executable path are injectable).
type Updater struct {
	Client     *http.Client
	StagingDir string
	// TargetExe is the running executable to replace. Defaults to os.Executable.
	TargetExe string
	// CurrentVersion is the running version (for comparison/reporting).
	CurrentVersion string
}

// Do runs check-injected download → verify → extract → install. It returns the
// rollback function (nil on success/NoOp) so the caller can undo if restart
// fails. On any error before install, the running binary is untouched.
func (u *Updater) Do(ctx context.Context, status ReleaseStatus, assetURL, checksumURL string, assetName string) (Result, func() error, error) {
	result := Result{PreviousVersion: u.CurrentVersion, NewVersion: status.LatestVersion}
	if !status.Available {
		return result, nil, errors.New("no update available")
	}
	if runtime.GOOS == "windows" {
		return result, nil, ErrPlatformUnsupported
	}
	client := u.Client
	if client == nil {
		client = DefaultClient()
	}
	staging := u.StagingDir
	if staging == "" {
		dir, err := os.MkdirTemp("", "datadeck-update-")
		if err != nil {
			return result, nil, fmt.Errorf("staging dir: %w", err)
		}
		staging = dir
	}

	var expected string
	if checksumURL != "" {
		body, err := getText(ctx, client, checksumURL)
		if err != nil {
			return result, nil, fmt.Errorf("fetch checksum: %w", err)
		}
		sum, ok := ParseChecksum(body, assetName)
		if !ok {
			return result, nil, fmt.Errorf("checksum for %s not found in release", assetName)
		}
		expected = sum
	}

	archivePath, err := DownloadVerified(ctx, client, assetURL, staging, assetName, expected)
	if err != nil {
		return result, nil, err
	}

	newExe, err := ExtractBinary(archivePath, staging)
	if err != nil {
		return result, nil, fmt.Errorf("extract: %w", err)
	}

	target := u.TargetExe
	if target == "" {
		if target, err = os.Executable(); err != nil {
			return result, nil, fmt.Errorf("resolve executable: %w", err)
		}
		if resolved, err := filepath.EvalSymlinks(target); err == nil {
			target = resolved
		}
	}

	rollback, cleanup, err := Install(target, newExe)
	if err != nil {
		return result, nil, err
	}
	result.RestartRequired = true
	// Caller commits: runs cleanup after a successful restart, or rollback.
	_ = cleanup
	return result, rollback, nil
}

func getText(ctx context.Context, client *http.Client, url string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("server returned %d", resp.StatusCode)
	}
	buf := make([]byte, 0, 4096)
	chunk := make([]byte, 4096)
	for {
		n, err := resp.Body.Read(chunk)
		buf = append(buf, chunk[:n]...)
		if err != nil {
			break
		}
	}
	return string(buf), nil
}
