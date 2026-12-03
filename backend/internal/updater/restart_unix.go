//go:build !windows

package updater

import (
	"os"
	"syscall"
)

// Restart replaces the current process image with the binary at target, reusing
// the same args and environment. The PID is unchanged, so the macOS launcher
// keeps supervising the same process (TERM/shutdown still work) while the app
// now runs the new version. Only returns on failure.
func Restart(target string) error {
	return syscall.Exec(target, os.Args, os.Environ())
}

// CanSelfRestart reports whether in-place restart is supported on this OS.
func CanSelfRestart() bool { return true }
