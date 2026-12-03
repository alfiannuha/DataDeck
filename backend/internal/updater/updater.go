// Package updater implements DataDeck's self-update: it resolves the correct
// release asset for the host OS/arch, downloads and SHA-256-verifies it, and
// atomically installs the new binary with rollback. It never touches the user's
// database, config, connections, or encryption key — only the executable file.
package updater

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// Repository is the official DataDeck release source. Hard-coded so the updater
// never trusts a URL supplied by a caller.
const (
	Owner = "alfiannuha"
	Repo  = "DataDeck"
	// latestReleaseURL is the GitHub API endpoint for the newest published release.
	latestReleaseURL = "https://api.github.com/repos/" + Owner + "/" + Repo + "/releases/latest"
)

// Release is the subset of the GitHub release payload the updater needs.
type Release struct {
	TagName     string  `json:"tag_name"`
	Name        string  `json:"name"`
	Body        string  `json:"body"`
	PublishedAt string  `json:"published_at"`
	Draft       bool    `json:"draft"`
	Prerelease  bool    `json:"prerelease"`
	Assets      []Asset `json:"assets"`
}

// Asset is one downloadable release file.
type Asset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

// ReleaseStatus is the result of a check, safe to return over the API.
type ReleaseStatus struct {
	CurrentVersion string `json:"current_version"`
	LatestVersion  string `json:"latest_version"`
	Available      bool   `json:"available"`
	ReleaseNotes   string `json:"release_notes"`
	PublishedAt    string `json:"published_at"`
	// AssetName is the resolved asset for this host (empty when unavailable).
	AssetName string `json:"asset_name"`
	// ChecksumURL is the release checksum file covering AssetName (empty if none).
	ChecksumURL string `json:"checksum_url"`
}

// DefaultClient is used when no client is supplied; bounded to avoid hangs.
func DefaultClient() *http.Client {
	return &http.Client{Timeout: 60 * time.Second}
}

// Check fetches the latest stable release and resolves the host asset.
func Check(ctx context.Context, client *http.Client, currentVersion, channel string) (ReleaseStatus, error) {
	if client == nil {
		client = DefaultClient()
	}
	status := ReleaseStatus{CurrentVersion: currentVersion}
	release, err := fetchLatest(ctx, client)
	if err != nil {
		return status, err
	}
	if release == nil {
		return status, nil
	}
	status.LatestVersion = release.TagName
	status.ReleaseNotes = release.Body
	status.PublishedAt = release.PublishedAt

	if !isNewer(release.TagName, currentVersion) {
		return status, nil // already up to date
	}
	status.Available = true
	asset := ResolveAsset(release.Assets, release.TagName, runtime.GOOS, runtime.GOARCH)
	if asset != nil {
		status.AssetName = asset.Name
		if checksum := FindChecksumAsset(release.Assets); checksum != nil {
			status.ChecksumURL = checksum.BrowserDownloadURL
		}
	}
	return status, nil
}

// fetchLatest returns the latest non-draft release (prerelease only for rc).
func fetchLatest(ctx context.Context, client *http.Client) (*Release, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, latestReleaseURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("release check failed: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("release check failed: GitHub returned %d", resp.StatusCode)
	}
	var release Release
	if err := json.NewDecoder(resp.Body).Decode(&release); err != nil {
		return nil, fmt.Errorf("decode release: %w", err)
	}
	if release.Draft {
		return nil, nil
	}
	return &release, nil
}

// ResolveAsset picks the platform binary archive for goos/goarch. It uses the
// published archive names produced by the release pipeline:
//
//	datadeck_<ver>_<goos>_<goarch>.tar.gz  (darwin/linux)
//	datadeck_<ver>_<goos>_<goarch>.zip     (windows)
//
// macOS uses the raw darwin binary archive (not the .dmg): replacing the embedded
// backend executable inside the .app bundle keeps Info.plist/resources/launcher
// intact, so the bundle stays valid and reopens via the launcher.
func ResolveAsset(assets []Asset, version, goos, goarch string) *Asset {
	name := ArchiveName(version, goos, goarch)
	for i := range assets {
		if assets[i].Name == name {
			return &assets[i]
		}
	}
	return nil
}

// ArchiveName builds the archive filename the pipeline publishes for a target.
func ArchiveName(version, goos, goarch string) string {
	tag := strings.TrimPrefix(version, "v")
	ext := ".tar.gz"
	if goos == "windows" {
		ext = ".zip"
	}
	return fmt.Sprintf("datadeck_%s_%s_%s%s", tag, goos, goarch, ext)
}

// FindChecksumAsset returns the release's checksum file (SHA256SUMS) if present.
func FindChecksumAsset(assets []Asset) *Asset {
	for i := range assets {
		if assets[i].Name == "SHA256SUMS" {
			return &assets[i]
		}
	}
	return nil
}

// ParseChecksum finds the hex digest for filename in a `sha256sum`-style file.
func ParseChecksum(text, filename string) (string, bool) {
	for _, line := range strings.Split(text, "\n") {
		fields := strings.Fields(strings.TrimSpace(line))
		if len(fields) != 2 {
			continue
		}
		// sha256sum may prefix the name with '*'.
		name := strings.TrimPrefix(fields[1], "*")
		if name == filename {
			return strings.ToLower(fields[0]), true
		}
	}
	return "", false
}

// DownloadVerified downloads assetURL and returns the file path only if its
// SHA-256 matches expected (when a checksum is provided).
func DownloadVerified(ctx context.Context, client *http.Client, assetURL, destDir, filename, expectedSha string) (string, error) {
	if client == nil {
		client = DefaultClient()
	}
	if err := os.MkdirAll(destDir, 0o700); err != nil {
		return "", fmt.Errorf("staging dir: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, assetURL, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("download: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("download: server returned %d", resp.StatusCode)
	}
	dest := filepath.Join(destDir, filename)
	out, err := os.Create(dest)
	if err != nil {
		return "", fmt.Errorf("create staging file: %w", err)
	}
	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(out, h), resp.Body); err != nil {
		_ = out.Close()
		_ = os.Remove(dest)
		return "", fmt.Errorf("download interrupted: %w", err)
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(dest)
		return "", fmt.Errorf("finalize download: %w", err)
	}
	got := hex.EncodeToString(h.Sum(nil))
	if expectedSha != "" && !strings.EqualFold(got, expectedSha) {
		_ = os.Remove(dest)
		return "", fmt.Errorf("checksum mismatch: got %s, want %s", got, expectedSha)
	}
	return dest, nil
}

// ExtractBinary extracts the `datadeck[.exe]` binary from a .tar.gz/.zip archive
// into destDir and returns its path.
func ExtractBinary(archivePath, destDir string) (string, error) {
	if strings.HasSuffix(archivePath, ".zip") {
		return extractZipBinary(archivePath, destDir)
	}
	return extractTarBinary(archivePath, destDir)
}

func isBinaryName(name string) bool {
	base := filepath.Base(name)
	return base == "datadeck" || base == "datadeck.exe"
}

func extractTarBinary(archivePath, destDir string) (string, error) {
	file, err := os.Open(archivePath)
	if err != nil {
		return "", err
	}
	defer func() { _ = file.Close() }()
	gz, err := gzip.NewReader(file)
	if err != nil {
		return "", fmt.Errorf("gzip: %w", err)
	}
	defer func() { _ = gz.Close() }()
	tr := tar.NewReader(gz)
	for {
		header, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", fmt.Errorf("tar: %w", err)
		}
		if header.Typeflag != tar.TypeReg || !isBinaryName(header.Name) {
			continue
		}
		out := filepath.Join(destDir, filepath.Base(header.Name))
		f, err := os.OpenFile(out, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
		if err != nil {
			return "", err
		}
		if _, err := io.Copy(f, tr); err != nil {
			_ = f.Close()
			return "", err
		}
		if err := f.Close(); err != nil {
			return "", err
		}
		return out, nil
	}
	return "", errors.New("archive does not contain a datadeck binary")
}

func extractZipBinary(archivePath, destDir string) (string, error) {
	zr, err := zip.OpenReader(archivePath)
	if err != nil {
		return "", err
	}
	defer func() { _ = zr.Close() }()
	for _, zf := range zr.File {
		if zf.FileInfo().IsDir() || !isBinaryName(zf.Name) {
			continue
		}
		rc, err := zf.Open()
		if err != nil {
			return "", err
		}
		out := filepath.Join(destDir, filepath.Base(zf.Name))
		f, err := os.OpenFile(out, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
		if err != nil {
			_ = rc.Close()
			return "", err
		}
		if _, err := io.Copy(f, rc); err != nil {
			_ = f.Close()
			_ = rc.Close()
			return "", err
		}
		_ = rc.Close()
		if err := f.Close(); err != nil {
			return "", err
		}
		return out, nil
	}
	return "", errors.New("archive does not contain a datadeck binary")
}

// Install atomically replaces targetExe with newExe, keeping a backup for
// rollback. Returns a rollback func and a cleanup func. Unix renames the running
// executable (allowed: the inode survives until exit); Windows cannot replace a
// running exe, so it reports that automatic install isn't supported there.
func Install(targetExe, newExe string) (rollback func() error, cleanup func(), err error) {
	if runtime.GOOS == "windows" {
		return nil, func() {}, errors.New("automatic install is not supported on Windows; use the release page")
	}
	backup := targetExe + ".old"
	_ = os.Remove(backup)
	if err := os.Rename(targetExe, backup); err != nil {
		return nil, func() {}, fmt.Errorf("stage backup: %w", err)
	}
	if err := os.Rename(newExe, targetExe); err != nil {
		// Restore the original so the app keeps working.
		_ = os.Rename(backup, targetExe)
		return nil, func() {}, fmt.Errorf("install new binary: %w", err)
	}
	if err := os.Chmod(targetExe, 0o755); err != nil {
		// Roll back: remove the (possibly non-executable) new file, restore old.
		_ = os.Remove(targetExe)
		_ = os.Rename(backup, targetExe)
		return nil, func() {}, fmt.Errorf("set permissions: %w", err)
	}
	rollback = func() error {
		_ = os.Remove(targetExe)
		return os.Rename(backup, targetExe)
	}
	cleanup = func() { _ = os.Remove(backup) }
	return rollback, cleanup, nil
}
