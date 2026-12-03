//go:build windows

package updater

import "errors"

// Restart is unsupported on Windows: the running .exe cannot be atomically
// replaced or re-executed in place. The frontend falls back to the release page.
func Restart(target string) error {
	return errors.New("in-place restart is not supported on Windows")
}

// CanSelfRestart reports whether in-place restart is supported on this OS.
func CanSelfRestart() bool { return false }
