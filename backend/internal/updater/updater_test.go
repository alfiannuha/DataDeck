package updater

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestIsNewer(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"v0.6.4", "0.6.3", true},
		{"0.6.3", "0.6.4", false},
		{"0.6.3", "0.6.3", false},
		{"1.0.0", "0.9.9", true},
		{"0.6.4", "0.6.4-rc.1", true},
		{"0.6.4-rc.1", "0.6.4", false},
	}
	for _, tc := range cases {
		if got := isNewer(tc.a, tc.b); got != tc.want {
			t.Errorf("isNewer(%q,%q)=%v want %v", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestResolveAsset(t *testing.T) {
	assets := []Asset{
		{Name: "datadeck_0.6.4_linux_amd64.tar.gz"},
		{Name: "datadeck_0.6.4_windows_amd64.zip"},
		{Name: "datadeck_0.6.4_darwin_arm64.tar.gz"},
		{Name: "SHA256SUMS"},
	}
	got := ResolveAsset(assets, "v0.6.4", "darwin", "arm64")
	if got == nil || got.Name != "datadeck_0.6.4_darwin_arm64.tar.gz" {
		t.Fatalf("darwin/arm64 asset = %v", got)
	}
	if ResolveAsset(assets, "v0.6.4", "linux", "arm64") != nil {
		t.Error("expected nil for missing linux/arm64 asset")
	}
}

func TestParseChecksum(t *testing.T) {
	text := "abc123  other.tgz\n" +
		"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  datadeck_0.6.4_darwin_arm64.tar.gz\n"
	got, ok := ParseChecksum(text, "datadeck_0.6.4_darwin_arm64.tar.gz")
	if !ok || got != "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" {
		t.Fatalf("parse = %q %v", got, ok)
	}
	if _, ok := ParseChecksum(text, "missing"); ok {
		t.Error("expected miss")
	}
}

// makeTarGz builds an in-memory .tar.gz containing a datadeck binary with body.
func makeTarGz(t *testing.T, body []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	if err := tw.WriteHeader(&tar.Header{Name: "datadeck", Mode: 0o755, Size: int64(len(body)), Typeflag: tar.TypeReg}); err != nil {
		t.Fatal(err)
	}
	if _, err := tw.Write(body); err != nil {
		t.Fatal(err)
	}
	_ = tw.Close()
	_ = gz.Close()
	return buf.Bytes()
}

func TestDownloadVerifyAndExtract(t *testing.T) {
	binary := []byte("#!/bin/sh\necho datadeck-new\n")
	archive := makeTarGz(t, binary)
	sum := sha256.Sum256(archive)
	sha := hex.EncodeToString(sum[:])

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(archive)
	}))
	defer srv.Close()

	dir := t.TempDir()
	path, err := DownloadVerified(context.Background(), srv.Client(), srv.URL+"/a.tar.gz", dir, "a.tar.gz", sha)
	if err != nil {
		t.Fatalf("download: %v", err)
	}
	exe, err := ExtractBinary(path, dir)
	if err != nil {
		t.Fatalf("extract: %v", err)
	}
	got, _ := os.ReadFile(exe)
	if !bytes.Equal(got, binary) {
		t.Errorf("extracted = %q", got)
	}
}

func TestDownloadChecksumMismatch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("data"))
	}))
	defer srv.Close()
	dir := t.TempDir()
	_, err := DownloadVerified(context.Background(), srv.Client(), srv.URL, dir, "a.tar.gz", "deadbeef")
	if err == nil {
		t.Fatal("expected checksum mismatch")
	}
	// Staging file must be removed.
	entries, _ := os.ReadDir(dir)
	if len(entries) != 0 {
		t.Errorf("staging not cleaned: %v", entries)
	}
}

func TestDownloadFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer srv.Close()
	_, err := DownloadVerified(context.Background(), srv.Client(), srv.URL, t.TempDir(), "a.tar.gz", "")
	if err == nil {
		t.Fatal("expected download error")
	}
}

func TestInstallAndRollback(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("install unsupported on windows")
	}
	dir := t.TempDir()
	target := filepath.Join(dir, "datadeck")
	if err := os.WriteFile(target, []byte("old"), 0o755); err != nil {
		t.Fatal(err)
	}
	newExe := filepath.Join(dir, "datadeck.new")
	if err := os.WriteFile(newExe, []byte("new"), 0o755); err != nil {
		t.Fatal(err)
	}
	rollback, cleanup, err := Install(target, newExe)
	if err != nil {
		t.Fatalf("install: %v", err)
	}
	got, _ := os.ReadFile(target)
	if string(got) != "new" {
		t.Errorf("target = %q, want new", got)
	}
	// Rollback restores the old binary.
	if err := rollback(); err != nil {
		t.Fatalf("rollback: %v", err)
	}
	got, _ = os.ReadFile(target)
	if string(got) != "old" {
		t.Errorf("after rollback = %q, want old", got)
	}
	cleanup()
}
